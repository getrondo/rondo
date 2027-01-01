import { createHash } from 'node:crypto';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type PersonIdType, SignupRoleEnum, SignupStatusEnum } from '@rondo/contracts';
import { DbService, person, team, teamColor, teamMember, lineupEntry, signup, telegramAccount, sentPoll, telegramPoll } from '@rondo/db';
import { asc, eq, and, gt, sql, max, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { badgeOfRow } from '../../@generic/util/badge-of-row.util.ts';
import { primaryAccount } from '../../person/util/primary-account.util.ts';

import type { TeamPlacementInterface } from '../interface/team-placement.interface.ts';

type Signed = readonly Pick<typeof signup.$inferSelect, 'personId' | 'status' | 'updatedAt'>[];

export class SquadService extends Context.Service<SquadService>()('@rondo/core/SquadService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const publishedPlacement = Effect.fn('SquadService.publishedPlacement')(function* (sessionId: SessionIdType) {
            const rows = yield* db
                .select({
                    personId: teamMember.personId,
                    name: person.displayName,
                    ordinal: team.ordinal,
                    emoji: teamColor.emoji,
                    colour: teamColor.name
                })
                .from(teamMember)
                .innerJoin(team, eq(team.id, teamMember.teamId))
                .innerJoin(person, eq(person.id, teamMember.personId))
                .leftJoin(teamColor, eq(teamColor.id, team.colorId))
                .where(eq(teamMember.sessionId, sessionId))
                .orderBy(asc(team.ordinal));

            return rows.map((row): TeamPlacementInterface => ({
                personId: row.personId,
                name: row.name,
                badge: badgeOfRow({ emoji: row.emoji, name: row.colour ?? '' })?.badge ?? `${row.ordinal}.`,
                team: row.ordinal
            }));
        });

        const forSession = Effect.fn('SquadService.forSession')(function* (sessionId: SessionIdType) {
            const posted = yield* db
                .select({
                    ordinal: team.ordinal,
                    personId: teamMember.personId,
                    isGk: teamMember.isGk,
                    isGuest: sql<boolean>`exists (select 1 from scheduling.signup guest where guest.session_id = ${sessionId}::uuid
                and guest.person_id = ${teamMember.personId} and guest.is_guest)`
                })
                .from(teamMember)
                .innerJoin(team, eq(team.id, teamMember.teamId))
                .where(eq(teamMember.sessionId, sessionId));

            if (isNotEmptyArray(posted)) {
                return posted;
            }

            const imported = yield* db
                .select({ ordinal: lineupEntry.teamOrdinal, personId: lineupEntry.personId, isGk: lineupEntry.isGk })
                .from(lineupEntry)
                .where(and(eq(lineupEntry.sessionId, sessionId), gt(lineupEntry.teamOrdinal, 0)));

            // A guest entry never has a person (lineup_entry_player_ck), so only players are left
            return imported.flatMap(row => (isDefined(row.personId) ? [{ ...row, personId: row.personId, isGuest: false }] : []));
        });

        const signedOf = (sessionId: SessionIdType) =>
            db
                .select({ personId: signup.personId, status: signup.status, updatedAt: signup.updatedAt })
                .from(signup)
                .where(eq(signup.sessionId, sessionId));

        // A «no» counts only when it is newer than the posted squad: a squad typed later overrules an older one
        const outAfter = Effect.fn('SquadService.outAfter')(function* (sessionId: SessionIdType, roster?: Signed) {
            const [posted] = yield* db
                .select({ at: max(team.publishedAt) })
                .from(team)
                .where(eq(team.sessionId, sessionId));
            const outs = roster ?? (yield* signedOf(sessionId));
            return new Set(
                outs
                    .filter(row => row.status === SignupStatusEnum.OUT && (!isDefined(posted?.at) || row.updatedAt > posted.at))
                    .map(row => row.personId)
            );
        });

        const storedTeams = Effect.fn('SquadService.storedTeams')(function* (sessionId: SessionIdType) {
            const squad = yield* forSession(sessionId);
            const rows = yield* db
                .select({ ordinal: team.ordinal, rank: team.rank, emoji: teamColor.emoji, colour: teamColor.name })
                .from(team)
                .leftJoin(teamColor, eq(teamColor.id, team.colorId))
                .where(eq(team.sessionId, sessionId))
                .orderBy(asc(team.ordinal));

            return rows
                .flatMap(row => (squad.some(entry => entry.ordinal === row.ordinal && !entry.isGuest) ? [row] : []))
                .map(row => ({
                    ordinal: row.ordinal,
                    rank: row.rank,
                    badge: badgeOfRow({ emoji: row.emoji, name: row.colour ?? '' })?.badge ?? `${row.ordinal}.`
                }));
        });

        // A short mark of the stored squad and its badges, carried by result buttons
        const fingerprint = Effect.fn('SquadService.fingerprint')(function* (sessionId: SessionIdType) {
            const teams = yield* storedTeams(sessionId);
            const squad = yield* forSession(sessionId);
            const shown = teams.map(entry => [
                entry.ordinal,
                entry.badge,
                squad
                    .filter(member => member.ordinal === entry.ordinal)
                    .map(member => member.personId)
                    .toSorted()
            ]);

            return createHash('sha256').update(JSON.stringify(shown)).digest('base64url').slice(0, 6);
        });

        // Squad members without a «yes» who still play: no sign-up in a game without a bot poll, or a «no» older than the squad
        const unsigned = Effect.fn('SquadService.unsigned')(function* (sessionId: SessionIdType, roster?: Signed) {
            const polls = yield* db
                .select({ pollId: telegramPoll.pollId })
                .from(telegramPoll)
                .where(and(eq(telegramPoll.sessionId, sessionId), sentPoll))
                .limit(1);
            const signed = roster ?? (yield* signedOf(sessionId));
            const later = yield* outAfter(sessionId, signed);
            const isUnsigned = (personId: PersonIdType): boolean => {
                const found = signed.find(row => row.personId === personId);

                return isDefined(found) ? found.status === SignupStatusEnum.OUT && !later.has(personId) : !isNotEmptyArray(polls);
            };
            const squad = (yield* forSession(sessionId)).filter(
                (member, index, list) =>
                    !member.isGuest && isUnsigned(member.personId) && list.findIndex(entry => entry.personId === member.personId) === index
            );
            const account = primaryAccount(db, sessionId);
            const rows = isNotEmptyArray(squad)
                ? yield* db
                      .select({
                          personId: person.id,
                          displayName: person.displayName,
                          tgUserId: account.tgUserId,
                          username: telegramAccount.username
                      })
                      .from(person)
                      .leftJoin(account, eq(account.personId, person.id))
                      .leftJoin(telegramAccount, eq(telegramAccount.tgUserId, account.tgUserId))
                      .where(
                          inArray(
                              person.id,
                              squad.map(member => member.personId)
                          )
                      )
                : [];

            return rows.map(row => ({
                personId: row.personId,
                displayName: row.displayName,
                tgUserId: row.tgUserId,
                username: row.username,
                isGuest: false,
                hostId: null,
                role: squad.some(member => member.personId === row.personId && member.isGk) ? SignupRoleEnum.GK : SignupRoleEnum.FIELD
            }));
        });

        return { publishedPlacement, forSession, outAfter, storedTeams, fingerprint, unsigned };
    })
}) {
    static readonly layer = Layer.effect(SquadService, SquadService.make);
}

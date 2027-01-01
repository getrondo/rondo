import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    SessionStatusEnum,
    SignupRoleEnum,
    SignupStatusEnum,
    type ActivityIdType,
    type SessionIdType,
    type CommunityIdType
} from '@rondo/contracts';
import {
    DbService,
    homeColour,
    person,
    playerProfile,
    session,
    signup,
    team,
    teamColor,
    teamMember,
    telegramAccount,
    PositionEnum
} from '@rondo/db';
import { and, asc, eq, inArray, lt, ne } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { badgeOfColour } from '../../@generic/util/badge-of-colour.util.ts';
import { badgeOfRow } from '../../@generic/util/badge-of-row.util.ts';
import { affinitiesOf } from '../../balance/util/affinities-of.util.ts';
import { habitsOf } from '../../balance/util/habits-of.util.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { primaryAccount } from '../../person/util/primary-account.util.ts';
import { ResultService } from '../../record/service/result.service.ts';
import { tierOfLevel } from '../../record/util/tier-of-level.util.ts';
import { SessionService } from '../../session/service/session.service.ts';

import { TeamPreferenceService } from './team-preference.service.ts';

import type { ColouredRowInterface } from '../../balance/interface/coloured-row.interface.ts';
import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { TeamMemberInterface } from '../interface/team-member.interface.ts';

export class TeamInputService extends Context.Service<TeamInputService>()('@rondo/core/TeamInputService', {
    make: Effect.gen(function* () {
        const resultService = yield* ResultService;
        const squadService = yield* SquadService;
        const db = yield* DbService;
        const sessionService = yield* SessionService;
        const teamPreferenceService = yield* TeamPreferenceService;

        const membersOf = Effect.fn('TeamInputService.membersOf')(function* (sessionId: SessionIdType, activityId: ActivityIdType) {
            const account = primaryAccount(db, sessionId);
            const rows = yield* db
                .select({
                    personId: signup.personId,
                    displayName: person.displayName,
                    isGuest: signup.isGuest,
                    hostId: signup.guestOfPersonId,
                    role: signup.role,
                    tgUserId: account.tgUserId,
                    username: telegramAccount.username
                })
                .from(signup)
                .innerJoin(person, eq(person.id, signup.personId))
                .leftJoin(account, eq(account.personId, signup.personId))
                .leftJoin(telegramAccount, eq(telegramAccount.tgUserId, account.tgUserId))
                .where(and(eq(signup.sessionId, sessionId), eq(signup.status, SignupStatusEnum.IN)))
                .orderBy(asc(signup.createdAt), asc(signup.personId));
            const unsigned = yield* squadService.unsigned(sessionId);
            const all = [...rows, ...unsigned];
            const { seedOf, strengthOf, hasLevels } = yield* resultService.ratingsOf(
                activityId,
                all.map(row => row.personId)
            );
            const members = all.map((row): TeamMemberInterface => {
                const seed = seedOf.get(row.personId);

                return {
                    personId: row.personId,
                    displayName: row.displayName,
                    isGuest: row.isGuest,
                    hostId: row.hostId,
                    isGk: row.role === SignupRoleEnum.GK,
                    tgUserId: row.tgUserId ?? null,
                    username: row.username ?? null,
                    tier: isDefined(seed) ? tierOfLevel(seed) : null
                };
            });
            return { members, seats: new Map(rows.map(row => [row.personId, row.role])), strengthOf, hasLevels };
        });

        const historyRows = Effect.fn('TeamInputService.historyRows')(function* (communityId: CommunityIdType, before: string) {
            const rows = yield* db
                .select({
                    game: teamMember.sessionId,
                    date: session.localDate,
                    team: team.ordinal,
                    player: teamMember.personId,
                    emoji: teamColor.emoji,
                    name: teamColor.name
                })
                .from(teamMember)
                .innerJoin(team, eq(team.id, teamMember.teamId))
                .leftJoin(teamColor, eq(teamColor.id, team.colorId))
                .innerJoin(session, eq(session.id, teamMember.sessionId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        lt(session.localDate, before),
                        ne(session.status, SessionStatusEnum.CANCELLED)
                    )
                );

            return rows.map((row): ColouredRowInterface => ({
                game: row.game,
                date: row.date,
                team: row.team,
                player: row.player,
                colour: badgeOfRow({ emoji: row.emoji, name: row.name ?? '' })?.colour ?? null
            }));
        });

        const load = Effect.fn('TeamInputService.load')(function* (communityId: CommunityIdType, sessionId: SessionIdType) {
            const game = yield* sessionService.require(communityId, sessionId);
            const activityId = yield* sessionService.requireActivityId(communityId, sessionId);
            const { members, seats, strengthOf, hasLevels } = yield* membersOf(sessionId, activityId);
            const ids = members.map(member => member.personId);
            const among = new Set(ids);
            const profiles = isNotEmptyArray(ids)
                ? yield* db
                      .select({ personId: person.id, positions: playerProfile.positions, colour: homeColour.colour })
                      .from(person)
                      .leftJoin(playerProfile, and(eq(playerProfile.personId, person.id), eq(playerProfile.activityId, activityId)))
                      .leftJoin(homeColour, and(eq(homeColour.personId, person.id), eq(homeColour.activityId, activityId)))
                      .where(inArray(person.id, ids))
                : [];
            const history = yield* historyRows(communityId, game.localDate);
            const { habits, recent, short } = habitsOf(history, game.localDate, among);
            const players = members.map(member => {
                const { mu, sigma } = strengthOf(member.personId);
                const positions = profiles.find(row => row.personId === member.personId)?.positions ?? [];

                return {
                    id: member.personId,
                    strength: mu,
                    uncertainty: sigma,
                    isGk: member.isGk,
                    roles: [
                        ...positions.filter(position => position !== PositionEnum.ANY && position !== PositionEnum.GK).slice(0, 1),
                        ...(member.tier === 'new' ? ['new'] : [])
                    ],
                    hostId: member.hostId,
                    shortScore: short.get(member.personId) ?? 0
                };
            });
            const affinities = affinitiesOf(
                history,
                new Map(
                    members
                        .filter(member => !member.isGuest)
                        .map(member => [
                            member.personId,
                            badgeOfColour(profiles.find(row => row.personId === member.personId)?.colour)?.colour ?? null
                        ])
                )
            );
            const settings = yield* teamPreferenceService.settings(communityId);

            return {
                game,
                members,
                seats,
                players,
                habits,
                recent,
                hasLevels,
                history,
                affinities,
                settings
            } satisfies TeamInputsInterface;
        });

        return { load };
    })
}) {
    static readonly layer = Layer.effect(TeamInputService, TeamInputService.make);
}

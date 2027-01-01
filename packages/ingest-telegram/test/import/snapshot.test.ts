import { layer, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { type SessionIdType, AliasResolutionEnum, CancelReasonEnum, RecordSourceEnum, SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { LinkEvidenceService } from '@rondo/core';
import {
    DbService,
    membership,
    person,
    pollVote,
    telegramAccount,
    attendance,
    session,
    lineupEntry,
    personAlias,
    telegramChat,
    messageRef,
    sessionChange,
    activity,
    team,
    teamMember,
    AttendanceOutcomeEnum,
    ChatKindEnum,
    EntryResolutionEnum,
    MessagePurposeEnum
} from '@rondo/db';
import { eq, and, sql } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Tracer from 'effect/Tracer';

import { ImportService } from '../../src/import/service/import.service.ts';
import { assemblePlan } from '../../src/plan/util/assemble-plan.util.ts';
import { extractAll } from '../../src/plan/util/extract-all.util.ts';
import { snapshotFixture } from '../@generic/constant/snapshot-fixture.constant.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';
import { ImportTestLayer } from '../@generic/layer/import-test.layer.ts';
import { accountPerson } from '../@generic/util/account-person.util.ts';
import { message } from '../@generic/util/message.util.ts';

const { games, ids, pollMessage, messages, pollIdIn, load, resolutions } = snapshotFixture;
layer(ImportTestLayer, { timeout: 60_000 })('loading a snapshot', it => {
    it.effect('loads accounts, votes, entries and one certain vote link', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const { communityId, stats, entries, aliases, alias } = yield* load('snapshot-fc');
            const striker = yield* accountPerson(ids.striker);
            const members = yield* db.select().from(membership).where(eq(membership.communityId, communityId));
            const [shown] = yield* db.select().from(person).where(eq(person.id, striker));
            const votes = yield* db
                .select()
                .from(pollVote)
                .where(eq(pollVote.pollId, pollIdIn('snapshot-fc', 0)));
            const bots = yield* db
                .select()
                .from(telegramAccount)
                .where(eq(telegramAccount.tgUserId, BigInt(ids.bot)));
            const guestsNamed = (raw: string) =>
                entries.filter(({ entry }) => entry.raw === raw).map(({ entry }) => [entry.isGuest, entry.guestOfPersonId]);
            const lastGame = entries.filter(({ localDate }) => localDate === '2025-05-12');
            const lastAttendance = yield* db
                .select()
                .from(attendance)
                .innerJoin(session, eq(session.id, attendance.sessionId))
                .where(and(eq(session.communityId, communityId), eq(session.localDate, '2025-05-12')));

            expect(stats).toMatchObject({
                sessions: games,
                accounts: 5,
                votes: games * 3,
                aliasLinks: 1,
                segmentLinks: 0,
                sharedEntries: 0,
                unassignedGuestRequests: 1
            });
            expect(members.map(({ status }) => status).toSorted()).toEqual(['active', 'active', 'left', 'left', 'left']);
            expect(bots).toEqual([]);
            expect(votes.map(({ choice }) => choice)).toEqual(['yes', 'yes', 'yes']);
            expect(alias('гонзо')).toMatchObject({ personId: striker, resolution: 'vote' });
            expect(shown?.displayName).toBe('Гонзо');
            const self = entries.filter(({ entry }) => entry.raw === 'Я');
            expect(self).toHaveLength(games - 1);
            expect(self.map(({ entry }) => entry.resolvedBy)).toEqual(Array.from({ length: games - 1 }, () => 'account'));
            expect(aliases.filter(({ kind }) => Object.is(kind, 'placeholder')).map(({ aliasNorm }) => aliasNorm)).toEqual(['зорро']);
            const placeholders = entries.filter(({ entry }) => entry.raw === 'Зорро');
            expect(placeholders).toHaveLength(games + 1);
            expect(placeholders.every(({ entry }) => !isDefined(entry.personId))).toBe(true);
            expect(entries.filter(({ entry }) => entry.raw === 'Пират').map(({ entry }) => !isDefined(entry.personId))).toEqual([
                false,
                true
            ]);
            expect(guestsNamed('Друг Гонзо')).toEqual([[true, striker]]);
            expect(guestsNamed('новый')).toEqual([[true, null]]);
            expect(
                entries
                    .filter(({ entry, localDate }) => localDate === '2025-05-01' && entry.aliasId === alias('гонзо')?.id)
                    .map(({ entry }) => [entry.raw, entry.isGuest])
            ).toEqual([
                ['Гонзо', false],
                ['Гонзо +1', true]
            ]);
            expect(lastGame.map(({ entry }) => [entry.teamOrdinal, entry.personId])).toEqual([
                [0, null],
                [0, null]
            ]);
            expect(lastAttendance).toEqual([]);
        })
    );

    it.effect('gives the same result twice, keeps manual overrides, unlinked nicknames and live line-ups', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'twice-fc';
            const first = yield* load(slug);
            const again = yield* load(slug);

            expect(again.stats).toEqual(first.stats);
            expect(resolutions(again.entries)).toEqual(resolutions(first.entries));

            const organizer = yield* accountPerson(ids.org);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            const manual = again.entries.find(({ entry }) => entry.raw === 'Олег');
            yield* db
                .update(lineupEntry)
                .set({ personId: other, resolvedBy: EntryResolutionEnum.MANUAL })
                .where(eq(lineupEntry.id, requiredId(manual?.entry.id)));
            yield* db
                .update(attendance)
                .set({ outcome: AttendanceOutcomeEnum.NO_SHOW, source: RecordSourceEnum.MANUAL })
                .where(and(eq(attendance.sessionId, requiredId(manual?.entry.sessionId)), eq(attendance.personId, organizer)));
            yield* db
                .update(personAlias)
                .set({ resolution: AliasResolutionEnum.GUEST })
                .where(eq(personAlias.id, requiredId(again.alias('гонзо')?.id)));
            yield* db
                .insert(telegramChat)
                .values({ chatId: -900n, communityId: again.communityId, kind: ChatKindEnum.SUPERGROUP, title: 'Test' });
            const live = again.entries.find(({ localDate }) => localDate === '2025-05-05');
            yield* db.insert(messageRef).values({
                chatId: -900n,
                messageId: live?.entry.messageId ?? 0,
                purpose: MessagePurposeEnum.LINEUP,
                entityType: 'session',
                entityId: requiredId(live?.entry.sessionId)
            });
            const third = yield* load(slug);
            const kept = third.entries.filter(({ entry }) => entry.sessionId === manual?.entry.sessionId);
            const [noShow] = yield* db
                .select()
                .from(attendance)
                .where(and(eq(attendance.sessionId, requiredId(manual?.entry.sessionId)), eq(attendance.personId, organizer)));
            const liveEntries = third.entries.filter(({ entry }) => entry.sessionId === live?.entry.sessionId);

            expect(kept.filter(({ entry }) => Object.is(entry.resolvedBy, 'manual')).map(({ entry }) => entry.personId)).toEqual([other]);
            expect(noShow?.outcome).toBe('no_show');
            expect(third.alias('гонзо')?.resolution).toBe('guest');
            expect(third.stats.aliasLinks).toBe(0);
            expect(third.entries.some(({ entry, localDate }) => entry.personId === striker && localDate !== '2025-05-05')).toBe(true);
            expect(liveEntries.map(({ entry }) => entry.id)).toContain(live?.entry.id);
        })
    );

    it.effect('upgrades an earlier import in place', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'upgrade-fc';
            const before = yield* load(slug, messages);
            const [legacy] = yield* db
                .insert(person)
                .values({ displayName: 'Legacy', source: RecordSourceEnum.IMPORT })
                .returning({ id: person.id });
            yield* db
                .update(personAlias)
                .set({ personId: legacy?.id, guestPersonId: legacy?.id, resolution: AliasResolutionEnum.SUGGESTED, occurrences: 99 })
                .where(eq(personAlias.id, requiredId(before.alias('олег')?.id)));
            const [stale] = yield* db
                .insert(person)
                .values({ displayName: 'Stale', source: RecordSourceEnum.IMPORT })
                .returning({ id: person.id });
            yield* db.insert(personAlias).values({
                communityId: before.communityId,
                personId: stale?.id,
                guestPersonId: stale?.id,
                alias: 'Нет такого',
                aliasNorm: 'нет такого',
                resolution: AliasResolutionEnum.SUGGESTED
            });
            const after = yield* load(slug, messages);
            const leftovers = yield* db
                .select({ id: person.id })
                .from(person)
                .where(eq(person.id, requiredId(stale?.id)));
            const sessions = yield* db
                .select({ ids: sql<string>`string_agg(${session.id}::text, ',' order by ${session.localDate})` })
                .from(session)
                .where(eq(session.communityId, after.communityId));

            expect(after.alias('олег')).toMatchObject({ personId: legacy?.id, occurrences: 6 });
            expect(after.alias('нет такого')).toBeUndefined();
            expect(leftovers).toHaveLength(1);
            expect(after.entries.map(({ entry }) => entry.sessionId)).toEqual(before.entries.map(({ entry }) => entry.sessionId));
            expect(sessions[0]?.ids.split(',')).toHaveLength(games);
        })
    );

    it.effect('keeps what an admin changed in an imported game, even its date', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'edited-fc';
            const first = yield* load(slug);
            const gameOn = (date: string) => requiredId(first.entries.find(({ localDate }) => localDate === date)?.entry.sessionId);
            const edited = gameOn('2025-05-07');
            const cancelled = gameOn('2025-05-08');
            const startsAt = DateTime.toDate(DateTime.makeUnsafe('2025-06-20T18:30:00Z'));
            yield* db
                .update(session)
                .set({ localDate: '2025-06-20', startsAt, endsAt: DateTime.toDate(DateTime.makeUnsafe('2025-06-20T20:00:00Z')) })
                .where(eq(session.id, edited));
            yield* db
                .update(session)
                .set({ status: SessionStatusEnum.CANCELLED, cancelReason: CancelReasonEnum.WEATHER })
                .where(eq(session.id, cancelled));
            yield* db.insert(sessionChange).values([edited, cancelled].map(sessionId => ({ sessionId, diff: {} })));
            const again = yield* load(slug);
            const all = yield* db.select().from(session).where(eq(session.communityId, again.communityId));
            const played = yield* db.select().from(attendance).where(eq(attendance.sessionId, cancelled));

            expect(all).toHaveLength(first.stats.sessions);
            expect(all.find(({ id }) => id === edited)).toMatchObject({ localDate: '2025-06-20', startsAt });
            expect(all.find(({ id }) => id === cancelled)).toMatchObject({ status: 'cancelled', cancelReason: 'weather' });
            expect(played).toEqual([]);
        })
    );

    it.effect('works without a snapshot', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;

            const config = { ...testConfig, slug: 'no-snapshot-fc' };
            const stats = yield* importService.loadPlan(config, assemblePlan(extractAll(messages, config), '2025-06-30'), {
                fileSha256: 'sha'
            });

            expect(stats).toMatchObject({ sessions: games, accounts: 1, votes: 0, aliasLinks: 0 });
        })
    );

    it.effect('backfills a live line-up of the old bot and keeps its game and its nicknames', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'old-bot-fc';
            const day = 2;
            const rest = messages.filter(({ id }) => id !== pollMessage(day) && id !== pollMessage(day) + 1);
            const { communityId } = yield* load(slug, rest);
            const [football] = yield* db.select().from(activity).where(eq(activity.communityId, communityId));
            const people = yield* db
                .insert(person)
                .values([{ displayName: 'Гонзо' }, { displayName: 'Странник' }])
                .returning({ id: person.id });
            const [, wanderer] = people;
            const [game] = yield* db
                .insert(session)
                .values({
                    communityId,
                    activityId: requiredId(football?.id),
                    localDate: '2025-05-03',
                    startsAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-03T17:00:00Z')),
                    status: SessionStatusEnum.PLAYED,
                    source: RecordSourceEnum.BOT
                })
                .returning({ id: session.id });
            const sessionId = requiredId(game?.id);
            const [oldTeam] = yield* db.insert(team).values({ sessionId, ordinal: 1 }).returning({ id: team.id });
            yield* db.insert(personAlias).values({
                communityId,
                personId: wanderer?.id,
                guestPersonId: wanderer?.id,
                alias: 'Странник',
                aliasNorm: 'странник'
            });
            yield* db.insert(teamMember).values(people.map(({ id }) => ({ teamId: requiredId(oldTeam?.id), sessionId, personId: id })));
            yield* db.insert(attendance).values(
                people.map(({ id }) => ({
                    sessionId,
                    personId: id,
                    outcome: AttendanceOutcomeEnum.ATTENDED,
                    source: RecordSourceEnum.BOT
                }))
            );
            yield* db.insert(telegramChat).values({ chatId: -901n, communityId, kind: ChatKindEnum.SUPERGROUP, title: 'Old' });
            yield* db.insert(messageRef).values({
                chatId: -901n,
                messageId: pollMessage(day) + 1,
                purpose: MessagePurposeEnum.LINEUP,
                entityType: 'session',
                entityId: sessionId
            });

            const partial = yield* load(
                slug,
                messages.filter(({ id }) => id !== pollMessage(day) + 1)
            );
            const untouchedTeam = yield* db.select().from(teamMember).where(eq(teamMember.sessionId, sessionId));
            const untouched = yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId));
            const full = yield* load(slug);
            const again = yield* load(slug);
            const sameDay = yield* db
                .select()
                .from(session)
                .where(and(eq(session.communityId, communityId), eq(session.localDate, '2025-05-03')));
            const ofGame = ({ entries }: typeof full) => entries.filter(({ entry }) => entry.sessionId === sessionId);

            expect(partial.alias('странник')?.personId).toBe(wanderer?.id);
            expect(untouched).toHaveLength(2);
            expect(untouchedTeam).toHaveLength(2);
            expect(sameDay.map(({ id }) => id)).toEqual([sessionId]);
            expect(ofGame(full).map(({ entry }) => entry.raw)).toEqual(['Я', 'Гонзо', 'Зорро', 'Олег', 'Зорро']);
            expect(resolutions(ofGame(again))).toEqual(resolutions(ofGame(full)));
        })
    );

    it.effect('keeps a game whose only manual work is an entry, and manual entries a new line-up does not match', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'manual-entry-fc';
            const first = yield* load(slug);
            const other = yield* accountPerson(ids.other);
            const linkTo = (date: string, raw: string) => {
                const found = first.entries.find(({ entry, localDate }) => localDate === date && entry.raw === raw)?.entry;

                return db
                    .update(lineupEntry)
                    .set({ personId: other, resolvedBy: EntryResolutionEnum.MANUAL })
                    .where(eq(lineupEntry.id, requiredId(found?.id)))
                    .returning({ sessionId: lineupEntry.sessionId });
            };
            const [gone] = yield* linkTo('2025-05-05', 'Олег');
            const [pollOnly] = yield* linkTo('2025-05-07', 'Олег');
            const [changed] = yield* linkTo('2025-05-09', 'Олег');
            const partial = messages
                .filter(({ id }) => ![pollMessage(4), pollMessage(4) + 1, pollMessage(6) + 1].includes(id))
                .map(item =>
                    item.id === pollMessage(8) + 1
                        ? message(item.id, '2025-05-09T12:00:00Z', {
                              text: 'Составы на сегодня, North:\n🟢Я, Гонзо\n🔵Семён',
                              authorId: ids.org
                          })
                        : item
                );
            const again = yield* load(slug, partial);
            const manualIn = (sessionId: SessionIdType | undefined) =>
                again.entries
                    .filter(({ entry }) => entry.sessionId === sessionId && Object.is(entry.resolvedBy, 'manual'))
                    .map(({ entry }) => entry.personId);
            const played = yield* db
                .select({ sessionId: attendance.sessionId })
                .from(attendance)
                .where(and(eq(attendance.personId, other), eq(attendance.sessionId, requiredId(changed?.sessionId))));

            expect(manualIn(gone?.sessionId)).toEqual([other]);
            expect(manualIn(pollOnly?.sessionId)).toEqual([other]);
            expect(manualIn(changed?.sessionId)).toEqual([other]);
            expect(played).toHaveLength(1);
        })
    );

    it.effect('writes line-ups only under the community lock', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            yield* db.execute(sql`
                create function play.require_lock() returns trigger language plpgsql as $$
                begin
                    if not exists (
                        select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
                        and ((classid::bigint << 32) | objid::bigint) = hashtextextended('rondo.community:locked-fc', 0)
                    ) then
                        raise exception 'no community lock';
                    end if;
                    return new;
                end $$`);
            yield* db.execute(
                sql`create trigger require_lock before insert on play.lineup_entry for each row execute function play.require_lock()`
            );
            const outcome = yield* Effect.exit(load('locked-fc')).pipe(
                Effect.ensuring(db.execute(sql`drop function play.require_lock cascade`).pipe(Effect.orDie))
            );

            expect(Exit.isSuccess(outcome)).toBe(true);
        })
    );

    it.effect('counts a person with two accounts as one voter and loads the evidence once', () =>
        Effect.gen(function* () {
            const linkEvidenceService = yield* LinkEvidenceService;
            const db = yield* DbService;
            const slug = 'two-accounts-fc';
            const { communityId } = yield* load(slug);
            const striker = yield* accountPerson(ids.striker);
            const original = yield* accountPerson(ids.other);
            yield* db
                .update(telegramAccount)
                .set({ personId: striker })
                .where(eq(telegramAccount.tgUserId, BigInt(ids.other)));
            const { squads } = yield* linkEvidenceService.load(communityId);
            const loads: string[] = [];
            const tracer = Tracer.make({
                span: options => {
                    loads.push(options.name);

                    return new Tracer.NativeSpan(options);
                }
            });
            yield* load(slug).pipe(Effect.withTracer(tracer));
            yield* db
                .update(telegramAccount)
                .set({ personId: original })
                .where(eq(telegramAccount.tgUserId, BigInt(ids.other)));

            expect(squads.find(({ date }) => date === '2025-05-04')?.yes?.size).toBe(1);
            expect(loads.filter(name => name === 'LinkEvidenceService.load')).toHaveLength(1);
        })
    );
});

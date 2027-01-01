import { layer, expect } from '@effect/vitest';
import { AliasLinkMethodEnum, AliasLinkStatusEnum, RecordSourceEnum, SessionStatusEnum, SportEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { AliasService } from '@rondo/core';
import {
    DbService,
    aliasLink,
    pollVote,
    session,
    community,
    activity,
    person,
    attendance,
    sessionChange,
    lineupEntry,
    importedPoll,
    telegramPoll,
    AttendanceOutcomeEnum,
    EntryResolutionEnum
} from '@rondo/db';
import { and, eq, inArray } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { ApprovalService } from '../../src/approval/service/approval.service.ts';
import { GameDecisionService } from '../../src/approval/service/game-decision.service.ts';
import { parseApprovals } from '../../src/approval/util/parse-approvals.util.ts';
import { parseGameDecisions } from '../../src/approval/util/parse-game-decisions.util.ts';
import { ImportService } from '../../src/import/service/import.service.ts';
import { snapshotFixture } from '../@generic/constant/snapshot-fixture.constant.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';
import { ImportTestLayer } from '../@generic/layer/import-test.layer.ts';
import { accountPerson } from '../@generic/util/account-person.util.ts';

const { linkColumns, games, ids, messages, chat, pollIdIn, snapshotOf, load, namedOn } = snapshotFixture;
layer(ImportTestLayer, { timeout: 60_000 })('loading a snapshot', it => {
    it.effect('refuses approvals for an unknown community with a config error', () =>
        Effect.gen(function* () {
            const approvals = yield* ApprovalService;
            const decidedAt = yield* DateTime.nowAsDate;
            const error = yield* Effect.flip(approvals.loadApprovals({ slug: 'missing-community', rows: [], decidedAt }));

            expect(error).toMatchObject({
                _tag: 'PrivateFileError',
                reason: 'Unknown community. Check the slug in the community config or import the community first.'
            });
        })
    );

    it.effect('keeps account entries ahead of an approval for the same player', () =>
        Effect.gen(function* () {
            const aliasService = yield* AliasService;
            const db = yield* DbService;
            const slug = 'ahead-fc';
            const mentioned = messages.map(item => (item.id === 12 ? { ...item, text: `${item.text}, @Striker` } : item));
            const first = yield* load(slug, [...mentioned, ...chat]);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            const row = {
                communityId: first.communityId,
                aliasId: requiredId(first.alias('семен')?.id),
                method: AliasLinkMethodEnum.OWNER_LIST,
                status: AliasLinkStatusEnum.APPROVED
            };
            const left = yield* accountPerson(ids.left);
            yield* db.insert(aliasLink).values([
                { ...row, personId: other, during: '(,)' },
                { ...row, aliasId: requiredId(first.alias('гонзо')?.id), personId: left, during: '(,)' }
            ]);
            yield* aliasService.applyApproved(first.communityId);
            const wide = yield* namedOn(first.communityId, '2025-05-02', [other]);
            yield* db.insert(aliasLink).values({ ...row, personId: striker, during: '[2025-05-02,2025-05-03)' });
            yield* aliasService.applyApproved(first.communityId);
            const listed = yield* namedOn(first.communityId, '2025-05-02', [striker, other]);

            expect(wide).toHaveLength(1);
            expect(listed).toEqual([{ raw: '@Striker', personId: striker, resolvedBy: 'handle' }]);
        })
    );

    it.effect('gives the second slot of a nickname to its other approved player', () =>
        Effect.gen(function* () {
            const aliasService = yield* AliasService;
            const db = yield* DbService;
            const mentioned = messages.map(item => (item.id === 12 ? { ...item, text: `${item.text}, @Striker` } : item));
            const first = yield* load('two-slots-fc', mentioned);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            const row = {
                communityId: first.communityId,
                aliasId: requiredId(first.alias('зорро')?.id),
                method: AliasLinkMethodEnum.OWNER_LIST,
                status: AliasLinkStatusEnum.APPROVED
            };
            yield* db.insert(aliasLink).values([
                { ...row, personId: striker, during: '[2025-05-02,2025-05-03)' },
                { ...row, personId: other, during: '(,)' }
            ]);
            yield* aliasService.applyApproved(first.communityId);
            const listed = yield* namedOn(first.communityId, '2025-05-02', [striker, other]);

            expect(new Map(listed.map(({ raw, personId }) => [raw, personId]))).toEqual(
                new Map([
                    ['@Striker', striker],
                    ['Зорро', other]
                ])
            );
            expect(listed).toHaveLength(2);
        })
    );

    it.effect('lets an approval of the owner replace the rejection of that day and reports other players on it', () =>
        Effect.gen(function* () {
            const approvalService = yield* ApprovalService;
            const db = yield* DbService;
            const slug = 'replace-fc';
            const first = yield* load(slug);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            const aliasId = requiredId(first.alias('гонзо')?.id);
            const row = { communityId: first.communityId, aliasId, method: AliasLinkMethodEnum.ADMIN };
            yield* db.insert(aliasLink).values([
                { ...row, personId: striker, during: '(,)', status: AliasLinkStatusEnum.REJECTED },
                { ...row, personId: other, during: '[2025-05-01,2025-05-03)', status: AliasLinkStatusEnum.APPROVED }
            ]);
            const rows = yield* parseApprovals(
                [`Гонзо|${ids.striker}|22|2025-05-03`, `Гонзо|${ids.striker}|12|2025-05-02`].join('\n'),
                testConfig
            );
            const decidedAt = DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z'));
            const loaded = yield* approvalService.loadApprovals({ slug, rows, decidedAt });
            const again = yield* approvalService.loadApprovals({ slug, rows, decidedAt });
            const links = yield* db
                .select(linkColumns)
                .from(aliasLink)
                .where(and(eq(aliasLink.aliasId, aliasId), eq(aliasLink.personId, striker)))
                .orderBy(aliasLink.during);

            expect(links.map(({ status, during }) => [status, during])).toEqual([
                ['rejected', '(,2025-05-02)'],
                ['approved', '[2025-05-02,2025-05-03)'],
                ['approved', '[2025-05-03,2025-05-04)'],
                ['rejected', '[2025-05-04,)']
            ]);
            expect(loaded).toMatchObject({ stored: 2, overlapDates: ['2025-05-02'] });
            expect(again).toMatchObject({ stored: 0, overlapDates: ['2025-05-02'] });
        })
    );

    it.effect('refuses to lose many stored votes without a flag', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;
            const db = yield* DbService;
            const slug = 'lost-votes-fc';
            const first = yield* load(slug, messages);
            const content = yield* snapshotOf(slug);
            const run = (allowRemoval: boolean) =>
                importService.importMessages({
                    config: { ...testConfig, slug },
                    messages,
                    fileSha256: 'sha',
                    snapshot: Option.some({ ...content, votes: content.votes.filter(({ userId }) => userId === ids.striker) }),
                    allowRemoval
                });
            const refused = yield* Effect.flip(run(false));
            const votes = yield* db
                .select()
                .from(pollVote)
                .innerJoin(session, eq(session.id, pollVote.sessionId))
                .where(eq(session.communityId, first.communityId));
            const allowed = yield* run(true);

            expect(refused).toMatchObject({ _tag: 'TooManyRemovedGamesError' });
            expect(votes.length).toBeGreaterThan(games);
            expect(allowed.votes).toBe(games);
        })
    );

    it.effect('refuses to lose many stored squads without a flag and names their dates', () =>
        Effect.gen(function* () {
            const slug = 'lost-squads-fc';
            const first = yield* load(slug, messages);
            const withoutSquads = messages.filter(({ id }) => id % 10 === 1);
            const refused = yield* Effect.flip(load(slug, withoutSquads, false));
            const kept = yield* load(slug, messages, false);
            const allowed = yield* load(slug, withoutSquads, true);
            const fewerGames = yield* Effect.flip(load(slug, withoutSquads.slice(0, 10), false));

            expect(refused).toMatchObject({ _tag: 'TooManyRemovedGamesError' });
            const squadDates = first.entries.filter(({ entry }) => entry.teamOrdinal > 0).map(({ localDate }) => localDate);
            expect(refused).toHaveProperty('dates', [...new Set(squadDates)]);
            expect(String(refused)).toContain('2025-05-01, 2025-05-02');
            expect(kept.entries.length).toBe(first.entries.length);
            expect(allowed.entries).toEqual([]);
            expect(fewerGames).toHaveProperty('dates', ['2025-05-11', '2025-05-12']);
        })
    );

    it.effect('adds no second game beside a decided one, also a game of the bot', () =>
        Effect.gen(function* () {
            const gameDecisionService = yield* GameDecisionService;
            const db = yield* DbService;
            const slug = 'beside-fc';
            yield* db.insert(community).values({ slug, name: slug });
            const [home] = yield* db.select().from(community).where(eq(community.slug, slug));
            const communityId = requiredId(home?.id);
            const [football] = yield* db.insert(activity).values({ communityId, sport: SportEnum.FOOTBALL, name: 'football' }).returning();
            const gameOn = {
                communityId,
                activityId: requiredId(football?.id),
                startsAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-02T17:00:00Z')),
                source: RecordSourceEnum.BOT
            };
            const [botGame, , single, ...twins] = yield* db
                .insert(session)
                .values([
                    { ...gameOn, localDate: '2025-05-02', status: SessionStatusEnum.CANCELLED },
                    { ...gameOn, localDate: '2025-05-02', status: SessionStatusEnum.CANCELLED, source: RecordSourceEnum.IMPORT },
                    { ...gameOn, localDate: '2025-05-03', status: SessionStatusEnum.PLAYED },
                    { ...gameOn, localDate: '2025-05-04', status: SessionStatusEnum.PLAYED },
                    { ...gameOn, localDate: '2025-05-04', status: SessionStatusEnum.PLAYED }
                ])
                .returning();
            const person1 = yield* db.insert(person).values({ displayName: 'Came' }).returning();
            const came = {
                sessionId: requiredId(single?.id),
                personId: requiredId(person1[0]?.id),
                outcome: AttendanceOutcomeEnum.ATTENDED,
                source: RecordSourceEnum.BOT
            };
            yield* db.insert(attendance).values(came);
            const decidedAt = DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z'));
            yield* db.insert(sessionChange).values({ sessionId: requiredId(botGame?.id), at: decidedAt, diff: { decision: 'cancelled' } });
            const decisions = yield* parseGameDecisions('2025-05-03|football|played\n2025-05-04|football|played');
            const loaded = yield* gameDecisionService.loadGameDecisions({ slug, decisions, decidedAt });
            const stillThere = yield* db.select().from(attendance).where(eq(attendance.sessionId, came.sessionId));
            const { stats } = yield* load(slug);
            yield* db.insert(sessionChange).values(twins.map(({ id }) => ({ sessionId: id, at: decidedAt, diff: { decision: 'played' } })));
            const reported = yield* load(slug);
            const stored = yield* db
                .select({ id: session.id, localDate: session.localDate, status: session.status })
                .from(session)
                .where(and(eq(session.communityId, communityId), inArray(session.localDate, ['2025-05-02', '2025-05-03'])))
                .orderBy(session.localDate);

            expect(loaded).toEqual({ decisions: 2, changed: 1, missing: [], ambiguous: ['2025-05-04|football'] });
            expect(stillThere).toHaveLength(1);
            expect(stats.ambiguousDates).toEqual([]);
            expect(reported.stats.ambiguousDates).toEqual(['2025-05-04']);
            expect(stored).toEqual([
                { id: botGame?.id, localDate: '2025-05-02', status: 'cancelled' },
                { id: single?.id, localDate: '2025-05-03', status: 'played' }
            ]);
        })
    );

    it.effect('keeps the attendance of a game whose only entries are guests from chat', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'chat-guest-fc';
            const squadless = messages.filter(item => item.id !== 12);
            const first = yield* load(slug, squadless);
            const striker = yield* accountPerson(ids.striker);
            const [game] = yield* db
                .select()
                .from(session)
                .where(and(eq(session.communityId, first.communityId), eq(session.localDate, '2025-05-02')));
            const sessionId = requiredId(game?.id);
            yield* db.insert(lineupEntry).values({
                sessionId,
                messageId: 5,
                teamOrdinal: 0,
                position: 1,
                resolvedBy: EntryResolutionEnum.GUEST,
                isGuest: true,
                guestOfPersonId: striker
            });
            yield* db
                .insert(attendance)
                .values({ sessionId, personId: striker, outcome: AttendanceOutcomeEnum.ATTENDED, source: RecordSourceEnum.BOT });
            yield* load(slug, squadless);
            const kept = yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId));

            expect(kept).toMatchObject([{ personId: striker, source: 'bot' }]);
        })
    );

    it.effect('never takes over polls of another community', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;
            const db = yield* DbService;
            const first = yield* load('polls-home-fc');
            const before = yield* db.select().from(importedPoll).where(eq(importedPoll.communityId, first.communityId));
            const content = yield* snapshotOf('polls-home-fc');
            const run = (slug: string) =>
                importService.importMessages({
                    config: { ...testConfig, slug },
                    messages,
                    fileSha256: 'sha',
                    snapshot: Option.fromNullishOr(content),
                    allowRemoval: true
                });
            const refused = yield* Effect.flip(run('polls-away-fc'));
            const ofHome = inArray(
                pollVote.pollId,
                before.map(poll => poll.pollId)
            );
            const votes = yield* db.delete(pollVote).where(ofHome).returning();
            const pollsOnly = yield* Effect.flip(run('polls-away-fc'));
            yield* db.insert(pollVote).values(votes);
            yield* db.delete(importedPoll).where(eq(importedPoll.communityId, first.communityId));
            const votesOnly = yield* Effect.flip(run('polls-away-fc'));
            const kept = yield* db.select().from(pollVote).where(ofHome);

            yield* db.delete(pollVote).where(ofHome);
            const [game] = yield* db.select().from(session).where(eq(session.communityId, first.communityId));
            yield* db.insert(telegramPoll).values({
                pollId: pollIdIn('polls-home-fc', 0),
                chatId: -1n,
                messageId: 1,
                sessionId: requiredId(game?.id),
                options: ['in', 'out']
            });
            const botPoll = yield* Effect.flip(run('polls-away-fc'));

            expect(botPoll).toMatchObject({ _tag: 'ForeignPollError' });
            expect(refused).toMatchObject({ _tag: 'ForeignPollError' });
            expect(refused).toHaveProperty('pollIds.length', games);
            expect(String(refused)).toContain(pollIdIn('polls-home-fc', 0));
            expect(votesOnly).toMatchObject({ _tag: 'ForeignPollError' });
            expect(pollsOnly).toMatchObject({ _tag: 'ForeignPollError' });
            expect(votes.length).toBeGreaterThan(0);
            expect(kept).toHaveLength(votes.length);
        })
    );
});

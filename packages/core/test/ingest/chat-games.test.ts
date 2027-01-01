import { expect, layer } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { requiredId } from '@rondo/contracts/testing';
import {
    DbService,
    extraction,
    ingestRun,
    lineupEntry,
    messageRef,
    ratingEvent,
    session,
    sourceRef,
    team,
    teamDraft,
    teamMember,
    AssignedByEnum,
    IngestSourceEnum,
    MessagePurposeEnum,
    RatingModelEnum,
    SourceRefKindEnum
} from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { IngestService } from '../../src/ingest/service/ingest.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';

import type { SessionIdType } from '@rondo/contracts';

const matchChat = -910;
const cancelChat = -920;

const seedMatchChat = Effect.fn('test.seedMatchChat')(function* (slug: string, secondChatId: number) {
    const ingestService = yield* IngestService;

    const telegramAccountService = yield* TelegramAccountService;

    const scoped = { ...seedConfig(slug), otherChats: [{ chatId: secondChatId, exportDir: 'second', matchPatterns: ['friendly'] }] };
    const { communityId } = yield* seedCommunity(scoped);
    const personId = yield* telegramAccountService.upsert({ id: 910n, firstName: 'Org' });
    const post = (
        { chatId, messageId, sentAt }: { readonly chatId: number; readonly messageId: number; readonly sentAt: string },
        content: { readonly text?: string; readonly question?: string }
    ) =>
        ingestService.groupMessage(communityId, scoped, {
            chatId: BigInt(chatId),
            isMain: chatId !== secondChatId,
            messageId,
            sentAt: new Date(sentAt),
            senderPersonId: personId,
            senderTgUserId: 910n,
            senderName: 'Org',
            isTrusted: true,
            ...(isDefined(content.text) ? { text: content.text } : {}),
            ...(isDefined(content.question) ? { poll: { question: content.question, answers: ['+', '-'] } } : {})
        });
    const db = yield* DbService;
    const entries = db
        .select({ chatId: lineupEntry.chatId, raw: lineupEntry.raw })
        .from(lineupEntry)
        .innerJoin(session, eq(session.id, lineupEntry.sessionId))
        .where(eq(session.communityId, communityId))
        .orderBy(lineupEntry.teamOrdinal, lineupEntry.position);

    const squads = db
        .selectDistinct({ sessionId: lineupEntry.sessionId, chatId: lineupEntry.chatId })
        .from(lineupEntry)
        .innerJoin(session, eq(session.id, lineupEntry.sessionId))
        .where(eq(session.communityId, communityId));

    return { communityId, post, entries, squads };
});

layer(CoreTestLayer, { timeout: 60_000 })('games in linked chats', it => {
    it.effect('stores a squad of the second chat with its chat and never replaces a main squad with it', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, post, entries } = yield* seedMatchChat('live-second-squad', matchChat);
            const second = 'Составы на сегодня, North:\n🟢Я, Иван\n🔵Олег, Семён';
            const main = 'Составы на сегодня, North:\n🟢Я, Глеб\n🔵Павел, Ян';
            yield* post({ chatId: -911, messageId: 1, sentAt: '2026-05-13T08:00:00Z' }, { question: 'Сегодня, 19.00 North' });
            yield* post({ chatId: matchChat, messageId: 2, sentAt: '2026-05-13T15:00:00Z' }, { text: second });
            const unpolled = yield* entries;
            yield* post({ chatId: matchChat, messageId: 3, sentAt: '2026-05-13T15:10:00Z' }, { question: 'Сегодня, 19.00 North' });
            yield* post({ chatId: matchChat, messageId: 4, sentAt: '2026-05-13T15:20:00Z' }, { text: second });
            const stored = yield* entries;
            yield* post({ chatId: -911, messageId: 5, sentAt: '2026-05-13T15:30:00Z' }, { text: main });
            yield* post({ chatId: matchChat, messageId: 6, sentAt: '2026-05-13T15:40:00Z' }, { text: second });
            const kept = yield* entries;
            const games = yield* db.select({ id: session.id }).from(session).where(eq(session.communityId, communityId));
            const teams = yield* db
                .select()
                .from(teamMember)
                .where(eq(teamMember.sessionId, requiredId(games[0]?.id)));

            expect(unpolled).toEqual([]);
            expect(stored.map(({ chatId }) => chatId)).toEqual([matchChat, matchChat, matchChat, matchChat]);
            expect(kept.map(({ chatId }) => chatId)).toEqual([null, null, null, null]);
            expect(kept.map(({ raw }) => raw)).toContain('Глеб');
            expect([games.length, teams.length]).toEqual([1, 4]);
        })
    );

    it.effect('keeps teams the bot published when a squad of the second chat follows', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const { communityId, post, entries } = yield* seedMatchChat('live-second-teams', matchChat);
            yield* post({ chatId: matchChat, messageId: 11, sentAt: '2026-05-13T08:00:00Z' }, { question: 'Сегодня, 19.00 North' });
            const [game] = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const sessionId = requiredId(game?.id);
            const personId = yield* telegramAccountService.upsert({ id: 912n, firstName: 'Player' });
            const [published] = yield* db
                .insert(team)
                .values({ sessionId, ordinal: 1, publishedAt: new Date('2026-05-13T10:00:00Z') })
                .returning();
            yield* db
                .insert(teamMember)
                .values({ teamId: requiredId(published?.id), sessionId, personId, assignedBy: AssignedByEnum.BALANCER });
            yield* post(
                { chatId: matchChat, messageId: 12, sentAt: '2026-05-13T15:00:00Z' },
                { text: 'Составы на сегодня, North:\n🟢Я, Иван\n🔵Олег, Семён' }
            );
            const members = yield* db.select().from(teamMember).where(eq(teamMember.sessionId, sessionId));

            expect(yield* entries).toEqual([]);
            expect(members.map(member => member.personId)).toEqual([personId]);
        })
    );

    it.effect('reads the match rules in squad headers of the second chat', () =>
        recordTelegram(function* () {
            const { post, entries } = yield* seedMatchChat('live-second-header', matchChat);
            const named = yield* post(
                { chatId: matchChat, messageId: 1, sentAt: '2026-05-13T15:00:00Z' },
                {
                    text: 'Составы на сегодня, friendly:\n🟢Я, Иван\n🔵Олег, Семён'
                }
            );

            expect(named.lineup).toBe(false);
            expect(yield* entries).toEqual([]);
        })
    );

    it.effect('suggests a cancellation from the second chat only for its own games, never on match days', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, post } = yield* seedMatchChat('live-second-cancel', cancelChat);
            const inDay = (date: string) => and(eq(session.communityId, communityId), eq(session.localDate, date));
            const cancel = { text: 'Сегодня отмена, дождь' };
            yield* post({ chatId: -921, messageId: 1, sentAt: '2026-05-13T08:00:00Z' }, { question: 'Сегодня, 19.00 North' });
            const foreign = yield* post({ chatId: cancelChat, messageId: 2, sentAt: '2026-05-13T09:00:00Z' }, cancel);
            yield* post({ chatId: cancelChat, messageId: 3, sentAt: '2026-05-20T08:00:00Z' }, { question: 'Сегодня, 19.00 North' });
            const own = yield* post({ chatId: cancelChat, messageId: 4, sentAt: '2026-05-20T09:00:00Z' }, cancel);
            yield* post({ chatId: -921, messageId: 5, sentAt: '2026-05-23T08:00:00Z' }, { question: 'Сегодня, 19.00 North' });
            const [saturday] = yield* db.select().from(session).where(inDay('2026-05-23'));
            yield* db.insert(messageRef).values({
                chatId: BigInt(cancelChat),
                messageId: 6,
                purpose: MessagePurposeEnum.POLL,
                entityType: 'session',
                entityId: requiredId(saturday?.id)
            });
            const weekend = yield* post({ chatId: cancelChat, messageId: 7, sentAt: '2026-05-23T09:00:00Z' }, cancel);
            const main = yield* post({ chatId: -921, messageId: 8, sentAt: '2026-05-23T10:00:00Z' }, cancel);

            expect([foreign, weekend].map(({ cancellation }) => isDefined(cancellation))).toEqual([false, false]);
            expect([own, main].map(({ cancellation }) => isDefined(cancellation))).toEqual([true, true]);
        })
    );

    it.effect('keeps main posts away from a game polled only in the second chat', () =>
        recordTelegram(function* () {
            const { communityId, post, entries } = yield* seedMatchChat('live-scope-only', -930);
            const db = yield* DbService;
            yield* post({ chatId: -930, messageId: 1, sentAt: '2026-05-13T08:00:00Z' }, { question: 'Сегодня, 19.00 North' });
            const [second] = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const cancelled = yield* post(
                { chatId: -931, messageId: 2, sentAt: '2026-05-13T09:00:00Z' },
                { text: 'Сегодня отмена, дождь' }
            );
            yield* post(
                { chatId: -931, messageId: 3, sentAt: '2026-05-13T15:00:00Z' },
                { text: 'Составы на сегодня, North:\n🟢Я, Иван\n🔵Олег, Семён' }
            );
            const rows = yield* entries;
            const [untouched] = yield* db
                .select()
                .from(session)
                .where(eq(session.id, requiredId(second?.id)));
            const secondEntries = yield* db
                .select()
                .from(lineupEntry)
                .where(eq(lineupEntry.sessionId, requiredId(second?.id)));

            expect(isDefined(cancelled.cancellation)).toBe(false);
            expect(untouched).toEqual(second);
            expect([rows.length, secondEntries.length]).toEqual([4, 0]);
        })
    );

    it.effect('finds the own game of each chat on a day with two', () =>
        recordTelegram(function* () {
            const { communityId, post, squads } = yield* seedMatchChat('live-scope-two', -940);
            const db = yield* DbService;
            yield* post({ chatId: -940, messageId: 1, sentAt: '2026-05-13T08:00:00Z' }, { question: 'Сегодня, 20.30 North' });
            yield* post({ chatId: -941, messageId: 2, sentAt: '2026-05-13T08:00:00Z' }, { question: 'Сегодня, 17.30 North' });
            const games = yield* db.select().from(session).where(eq(session.communityId, communityId)).orderBy(session.startsAt);
            const cancelOf = (chatId: number) =>
                post({ chatId, messageId: 3, sentAt: '2026-05-13T09:00:00Z' }, { text: 'Сегодня отмена, дождь' });
            const cancelled = [yield* cancelOf(-941), yield* cancelOf(-940)];
            const squad = { text: 'Составы на сегодня, North:\n🟢Я, Иван\n🔵Олег, Семён' };
            yield* post({ chatId: -941, messageId: 4, sentAt: '2026-05-13T15:00:00Z' }, squad);
            yield* post({ chatId: -940, messageId: 5, sentAt: '2026-05-13T15:00:00Z' }, squad);
            const squadGames = yield* squads;

            expect(cancelled.map(({ cancellation }) => cancellation?.sessionId)).toEqual(games.map(({ id }) => id));
            expect(squadGames).toHaveLength(2);
            expect(squadGames).toEqual(
                expect.arrayContaining([
                    { sessionId: games[0]?.id, chatId: null },
                    { sessionId: games[1]?.id, chatId: -940 }
                ])
            );
        })
    );

    it.effect('finds main games without a poll, with an imported poll or with an imported squad', () =>
        recordTelegram(function* () {
            const sessionService = yield* SessionService;

            const { communityId, post } = yield* seedMatchChat('live-scope-main', -950);
            const db = yield* DbService;
            const importedRef = Effect.fn('test.importedRef')(function* (
                entityId: SessionIdType,
                chatId: number | null,
                kind: SourceRefKindEnum.POLL | SourceRefKindEnum.LINEUP
            ) {
                const [run] = yield* db
                    .insert(ingestRun)
                    .values({ communityId, source: IngestSourceEnum.TELEGRAM_JSON, fileSha256: 'sha', parserVersion: '2' })
                    .returning();
                const [ref] = yield* db
                    .insert(sourceRef)
                    .values({
                        runId: requiredId(run?.id),
                        communityId,
                        chatId,
                        messageId: Number(`${kind.length}${Math.abs(chatId ?? 0)}`),
                        sentAt: yield* DateTime.nowAsDate,
                        kind
                    })
                    .returning();
                yield* db.insert(extraction).values({ sourceRefId: requiredId(ref?.id), entityType: 'scheduling.session', entityId });
            });
            const gameOn = (localDate: string) =>
                sessionService.create({
                    communityId,
                    timezone: 'Europe/Vienna',
                    localDate,
                    localTime: '19:00',
                    venueId: null,
                    capacityMax: null,
                    title: null,
                    actorPersonId: null
                });
            const bare = yield* gameOn('2026-05-13');
            const polled = yield* gameOn('2026-05-20');
            const squadOnly = yield* gameOn('2026-05-27');
            yield* importedRef(polled, null, SourceRefKindEnum.POLL);
            yield* importedRef(squadOnly, null, SourceRefKindEnum.LINEUP);
            yield* importedRef(squadOnly, -950, SourceRefKindEnum.POLL);
            const unposted = yield* post({ chatId: -950, messageId: 8, sentAt: '2026-05-13T08:00:00Z' }, { text: 'Сегодня отмена, дождь' });
            const foreign = yield* post({ chatId: -950, messageId: 9, sentAt: '2026-05-20T08:00:00Z' }, { text: 'Сегодня отмена, дождь' });
            const cancelOn = (messageId: number, date: string) =>
                post({ chatId: -951, messageId, sentAt: `${date}T09:00:00Z` }, { text: 'Сегодня отмена, дождь' });
            const found = [yield* cancelOn(1, '2026-05-13'), yield* cancelOn(2, '2026-05-20'), yield* cancelOn(3, '2026-05-27')];

            expect([unposted, foreign].map(({ cancellation }) => isDefined(cancellation))).toEqual([false, false]);
            expect(found.map(({ cancellation }) => cancellation?.sessionId)).toEqual([bare, polled, squadOnly]);
        })
    );

    it.effect('reads match words and places in cancellations of the second chat', () =>
        recordTelegram(function* () {
            const { post } = yield* seedMatchChat('live-cancel-words', -960);
            yield* post({ chatId: -960, messageId: 1, sentAt: '2026-05-13T08:00:00Z' }, { question: 'Сегодня, 19.00 North' });
            const friendly = yield* post(
                { chatId: -960, messageId: 2, sentAt: '2026-05-13T09:00:00Z' },
                { text: 'Friendly сегодня отменяется' }
            );
            const own = yield* post({ chatId: -960, messageId: 3, sentAt: '2026-05-13T10:00:00Z' }, { text: 'Сегодня отмена, дождь' });

            expect([friendly, own].map(({ cancellation }) => isDefined(cancellation))).toEqual([false, true]);
        })
    );

    it.effect('keeps a game without a poll with the chat that posted its squad', () =>
        recordTelegram(function* () {
            const { communityId, post, squads } = yield* seedMatchChat('live-scope-squad', -970);
            const db = yield* DbService;
            const squad = { text: 'Составы на сегодня, North:\n🟢Я, Иван\n🔵Олег, Семён' };
            const cancel = { text: 'Сегодня отмена, дождь' };
            yield* post({ chatId: -970, messageId: 1, sentAt: '2026-05-13T07:00:00Z' }, squad);
            const [second] = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const foreign = yield* post({ chatId: -971, messageId: 2, sentAt: '2026-05-13T08:00:00Z' }, cancel);
            const own = yield* post({ chatId: -970, messageId: 3, sentAt: '2026-05-13T08:00:00Z' }, cancel);
            yield* post({ chatId: -971, messageId: 4, sentAt: '2026-05-13T09:00:00Z' }, squad);
            const squadGames = yield* squads;
            const mainGame = squadGames.find(({ chatId }) => !isDefined(chatId));
            const main = yield* post({ chatId: -971, messageId: 5, sentAt: '2026-05-13T10:00:00Z' }, cancel);

            expect(isDefined(foreign.cancellation)).toBe(false);
            expect(own.cancellation?.sessionId).toBe(second?.id);
            expect(squadGames).toHaveLength(2);
            expect(squadGames).toContainEqual({ sessionId: second?.id, chatId: -970 });
            expect(main.cancellation?.sessionId).toBe(mainGame?.sessionId);
        })
    );

    it.effect('never replaces the teams or the draft of a game with a result or a line-up being sent by a hand-posted squad', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const { communityId, post } = yield* seedMatchChat('live-fixed-fc', -9301);
            const postSquad = (messageId: number, text: string) =>
                post({ chatId: -980, messageId, sentAt: '2026-05-04T15:00:00Z' }, { text: `Составы на сегодня, North:\n${text}` });
            yield* post({ chatId: -980, messageId: 1, sentAt: '2026-05-03T18:00:00Z' }, { question: 'Понедельник, 4 мая, 19.00 North' });
            yield* postSquad(2, '🟢Я, Иван\n🔵Олег, Семён');
            const [game] = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const sessionId = requiredId(game?.id);
            yield* db.insert(teamDraft).values({ sessionId, communityId, state: {}, version: 7 });
            const entries = () => db.select({ raw: lineupEntry.raw }).from(lineupEntry).where(eq(lineupEntry.sessionId, sessionId));
            const teams = () =>
                db.select({ id: team.id, rank: team.rank }).from(team).where(eq(team.sessionId, sessionId)).orderBy(team.id);
            const version = () => db.select({ version: teamDraft.version }).from(teamDraft).where(eq(teamDraft.sessionId, sessionId));
            const refs = () =>
                db
                    .select()
                    .from(messageRef)
                    .where(and(eq(messageRef.entityId, sessionId), eq(messageRef.purpose, MessagePurposeEnum.LINEUP)));
            const snapshot = Effect.all([entries(), teams(), version(), refs()], { concurrency: 1 });
            const attempt = (messageId: number) =>
                Effect.gen(function* () {
                    const before = yield* snapshot;
                    const result = yield* Effect.exit(postSquad(messageId, '🟢Я, Олег\n🔵Иван, Семён'));

                    return { before, after: yield* snapshot, result };
                });
            yield* db.update(team).set({ rank: 1 }).where(eq(team.sessionId, sessionId));
            const ranked = yield* attempt(3);
            yield* db.update(team).set({ rank: null }).where(eq(team.sessionId, sessionId));
            const [activityRow] = yield* db.select().from(session).where(eq(session.id, sessionId));
            const player = yield* telegramAccountService.upsert({ id: 931n, firstName: 'Rated' });
            yield* db.insert(ratingEvent).values({
                personId: player,
                activityId: requiredId(activityRow?.activityId),
                model: RatingModelEnum.OPENSKILL_PL,
                sessionId,
                muBefore: 25,
                muAfter: 26,
                sigmaBefore: 8,
                sigmaAfter: 8
            });
            const rated = yield* attempt(4);
            yield* db.delete(ratingEvent).where(eq(ratingEvent.sessionId, sessionId));
            const now = yield* DateTime.nowAsDate;
            const publishToken = '00000000-0000-4000-8000-000000000004';
            yield* db.update(teamDraft).set({ publishToken, publishAt: now }).where(eq(teamDraft.sessionId, sessionId));
            const sending = yield* attempt(5);
            yield* TestClock.adjust('60 seconds');
            const abandoned = yield* attempt(6);

            for (const kept of [ranked, rated, sending]) {
                expect(kept.result._tag).toBe('Success');
                expect(kept.after).toEqual(kept.before);
            }

            expect(abandoned.after).not.toEqual(abandoned.before);
        })
    );
});

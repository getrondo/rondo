import { layer, expect } from '@effect/vitest';
import { ChatPurposeEnum, RecordSourceEnum, SessionStatusEnum, VoteChoiceEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { LinkEvidenceService, type TelegramMessageType } from '@rondo/core';
import {
    DbService,
    telegramChat,
    sourceRef,
    messageRef,
    extraction,
    session,
    importedPoll,
    pollVote,
    lineupEntry,
    telegramPoll,
    ChatKindEnum,
    EntryResolutionEnum,
    MessagePurposeEnum,
    SourceRefKindEnum
} from '@rondo/db';
import { and, eq, asc, inArray } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { twoChatFixture } from '../@generic/constant/two-chat-fixture.constant.ts';
import { ImportTestLayer } from '../@generic/layer/import-test.layer.ts';
import { accountPerson } from '../@generic/util/account-person.util.ts';
import { message } from '../@generic/util/message.util.ts';

import type { SecondInterface } from '../@generic/interface/second.interface.ts';

const { ids, secondChat, mondays, pollOn, postsOn, load, wednesdayPosts } = twoChatFixture;
const at = (id: number, date: string, hour: number): TelegramMessageType => ({
    ...pollOn(id, date),
    sentAt: DateTime.toDate(DateTime.makeUnsafe(`${date}T0${hour}:00:00Z`))
});

const forward = (id: number, date: string): TelegramMessageType => ({
    ...pollOn(id, date),
    forwardedFrom: 'Bot',
    forwardedFromId: ids.bot
});

layer(ImportTestLayer, { timeout: 60_000 })('a community with two chats', it => {
    it.effect('knows a poll of the bot by its author, also when its game was deleted', () =>
        Effect.gen(function* () {
            const slug = 'two-deleted-fc';
            const main = [
                ...postsOn(mondays, 'Олег, Семён'),
                message(61, '2025-05-14T08:00:00Z', {
                    text: undefined,
                    author: 'Bot',
                    authorId: ids.bot,
                    poll: { question: 'Сегодня, 19.00 North', answers: ['+', '-'] }
                })
            ];

            const second: SecondInterface = {
                messages: [pollOn(51, '2025-05-14'), forward(52, '2025-05-21')],
                pollIds: new Map([
                    [51, `${slug}-m-6`],
                    [52, `${slug}-gone`]
                ])
            };
            const { games } = yield* load(slug, second, { main });

            expect(games.map(({ localDate }) => localDate)).toEqual(mondays);
        })
    );

    it.effect('stops before anything is matched when a stored chat is not configured', () =>
        Effect.gen(function* () {
            const slug = 'two-unknown-fc';
            const first = yield* load(slug, wednesdayPosts(slug));
            const refused = yield* Effect.flip(load(slug));
            const again = yield* load(slug, wednesdayPosts(slug));

            expect(refused).toMatchObject({ _tag: 'UnknownChatError', chatIds: [secondChat] });
            expect(String(refused)).toContain(`${secondChat}`);
            expect(again.games.map(({ id }) => id)).toEqual(first.games.map(({ id }) => id));
        })
    );

    it.effect('accepts stored posts with the chat id of the linked main chat', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-linked-fc';
            const { communityId, games } = yield* load(slug);
            const mainChat = secondChat - 20;
            yield* db.insert(telegramChat).values({
                chatId: BigInt(mainChat),
                communityId,
                kind: ChatKindEnum.SUPERGROUP,
                title: 'Main',
                purpose: ChatPurposeEnum.MAIN
            });
            yield* db
                .update(sourceRef)
                .set({ chatId: mainChat })
                .where(and(eq(sourceRef.communityId, communityId), eq(sourceRef.messageId, 1)));
            const again = yield* load(slug);

            expect(again.games.map(({ id }) => id)).toEqual(games.map(({ id }) => id));
        })
    );

    it.effect('never matches main posts with live posts of a linked chat that is not configured', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-stray-fc';
            const { communityId, games } = yield* load(slug);
            const [mainChat, strayChat] = [secondChat - 30, secondChat - 31];
            const linkedAt = (day: number) => ({
                communityId,
                kind: ChatKindEnum.SUPERGROUP,
                createdAt: DateTime.toDate(DateTime.makeUnsafe(Date.UTC(2025, 0, day)))
            });
            yield* db.insert(telegramChat).values([
                { ...linkedAt(1), chatId: BigInt(mainChat), title: 'Main' },
                { ...linkedAt(2), chatId: BigInt(strayChat), title: 'Stray' }
            ]);
            yield* db.insert(messageRef).values([
                {
                    chatId: BigInt(strayChat),
                    messageId: 11,
                    purpose: MessagePurposeEnum.POLL,
                    entityType: 'session',
                    entityId: requiredId(games[0]?.id)
                },
                {
                    chatId: BigInt(mainChat),
                    messageId: 21,
                    purpose: MessagePurposeEnum.POLL,
                    entityType: 'session',
                    entityId: requiredId(games[2]?.id)
                }
            ]);
            const again = yield* load(slug);
            const refs = yield* db
                .select({ messageId: sourceRef.messageId, sessionId: extraction.entityId })
                .from(sourceRef)
                .innerJoin(extraction, eq(extraction.sourceRefId, sourceRef.id))
                .where(and(eq(sourceRef.communityId, communityId), eq(sourceRef.kind, SourceRefKindEnum.POLL)))
                .orderBy(asc(sourceRef.messageId));

            expect(again.games.map(({ id }) => id)).toEqual(games.map(({ id }) => id));
            expect(refs).toEqual([1, 11, 31].map((messageId, index) => ({ messageId, sessionId: games[[0, 1, 3][index] ?? 0]?.id })));
        })
    );

    it.effect('leaves a squad to a live post only when the squad came from that post', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-own-roster-fc';
            const { communityId, games } = yield* load(slug);
            const mainChat = BigInt(secondChat - 40);
            yield* db.insert(telegramChat).values({ chatId: mainChat, communityId, kind: ChatKindEnum.SUPERGROUP, title: 'Main' });
            yield* db.insert(messageRef).values([
                {
                    chatId: mainChat,
                    messageId: 12,
                    purpose: MessagePurposeEnum.LINEUP,
                    entityType: 'session',
                    entityId: requiredId(games[1]?.id)
                },
                {
                    chatId: mainChat,
                    messageId: 900,
                    purpose: MessagePurposeEnum.LINEUP,
                    entityType: 'session',
                    entityId: requiredId(games[2]?.id)
                }
            ]);
            const { entries } = yield* load(slug, undefined, { main: postsOn(mondays, 'Олег, Павел') });
            const namesOn = (date: string) => entries.filter(entry => entry.date === date).map(({ raw }) => raw);

            expect(namesOn('2025-05-12')).toContain('Семён');
            expect(namesOn('2025-05-19')).toContain('Павел');
        })
    );

    it.effect('never puts a main poll on a live game of the second chat 90 minutes away', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-main-near-fc';
            const [chatId, mainChat] = [secondChat - 50, secondChat - 51];
            const second = { messages: [pollOn(91, '2025-06-04')], pollIds: new Map([[91, `${slug}-s-9`]]), chatId };
            const first = yield* load(slug, second);
            yield* db.insert(telegramChat).values(
                [chatId, mainChat].map(id => ({
                    chatId: BigInt(id),
                    communityId: first.communityId,
                    kind: ChatKindEnum.SUPERGROUP,
                    title: 'Chat'
                }))
            );
            const liveGame = Effect.fn('test.liveGame')(function* (startsAt: string, messageId: number, chats: readonly number[]) {
                const [game] = yield* db
                    .insert(session)
                    .values({
                        communityId: first.communityId,
                        activityId: requiredId(first.games[0]?.activityId),
                        localDate: startsAt.slice(0, 10),
                        startsAt: DateTime.toDate(DateTime.makeUnsafe(startsAt)),
                        status: SessionStatusEnum.PLAYED,
                        source: RecordSourceEnum.BOT
                    })
                    .returning();
                yield* db.insert(messageRef).values(
                    chats.map(chat => ({
                        chatId: BigInt(chat),
                        messageId,
                        purpose: MessagePurposeEnum.POLL,
                        entityType: 'session',
                        entityId: requiredId(game?.id)
                    }))
                );
            });
            yield* liveGame('2025-05-14T18:30:00Z', 501, [chatId]);
            yield* liveGame('2025-05-21T18:00:00Z', 502, [chatId]);
            yield* liveGame('2025-05-28T18:30:00Z', 503, [chatId, mainChat]);
            const main = [...postsOn(mondays, 'Олег, Семён'), pollOn(61, '2025-05-14'), pollOn(71, '2025-05-21'), pollOn(81, '2025-05-28')];
            const { games } = yield* load(slug, second, { main });
            const on = (date: string) => games.filter(({ localDate }) => localDate === date).length;

            expect([on('2025-05-14'), on('2025-05-21'), on('2025-05-28')]).toEqual([2, 1, 1]);
        })
    );

    it.effect('stores a poll with its first post, and takes the votes of that chat when the main one has none', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-original-fc';

            const main = [...postsOn(mondays, 'Олег, Семён'), at(61, '2025-05-14', 9), at(71, '2025-05-21', 7)];
            const shared = new Map([
                [61, `${slug}-s-first`],
                [71, `${slug}-s-later`]
            ]);
            const { communityId } = yield* load(
                slug,
                {
                    messages: [at(51, '2025-05-14', 8), at(52, '2025-05-21', 8)],
                    pollIds: new Map([
                        [51, `${slug}-s-first`],
                        [52, `${slug}-s-later`]
                    ])
                },
                { main, botPolls: shared }
            );
            const polls = yield* db
                .select({
                    pollId: importedPoll.pollId,
                    chatId: importedPoll.chatId,
                    messageId: importedPoll.messageId,
                    postedAt: importedPoll.postedAt
                })
                .from(importedPoll)
                .where(and(eq(importedPoll.communityId, communityId), inArray(importedPoll.pollId, [...shared.values()])))
                .orderBy(asc(importedPoll.pollId));
            const votes = yield* db
                .select()
                .from(pollVote)
                .where(inArray(pollVote.pollId, [...shared.values()]));

            expect(polls).toEqual([
                {
                    pollId: `${slug}-s-first`,
                    chatId: secondChat,
                    messageId: 51,
                    postedAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-14T08:00:00Z'))
                },
                {
                    pollId: `${slug}-s-later`,
                    chatId: null,
                    messageId: 71,
                    postedAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-21T07:00:00Z'))
                }
            ]);
            expect(votes.map(({ pollId }) => pollId)).toEqual([`${slug}-s-first`, `${slug}-s-first`]);
        })
    );

    it.effect('never puts a poll of the second chat on a stored game 90 minutes away', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-stored-fc';
            const first = yield* load(slug);
            const [stored] = yield* db
                .insert(session)
                .values({
                    communityId: first.communityId,
                    activityId: requiredId(first.games[0]?.activityId),
                    localDate: '2025-05-14',
                    startsAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-14T18:30:00Z')),
                    status: SessionStatusEnum.PLAYED,
                    source: RecordSourceEnum.BOT
                })
                .returning();
            const far = yield* load(slug, { messages: [pollOn(11, '2025-05-14')], pollIds: new Map([[11, `${slug}-s-1`]]) });
            const onDay = far.games.filter(({ localDate }) => localDate === '2025-05-14');

            expect(onDay).toHaveLength(2);
            yield* db
                .update(session)
                .set({ startsAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-14T17:30:00Z')) })
                .where(eq(session.id, requiredId(stored?.id)));
            yield* db
                .delete(session)
                .where(
                    and(
                        eq(session.communityId, first.communityId),
                        eq(session.source, RecordSourceEnum.IMPORT),
                        eq(session.localDate, '2025-05-14')
                    )
                );
            const near = yield* load(slug, { messages: [pollOn(11, '2025-05-14')], pollIds: new Map([[11, `${slug}-s-1`]]) });

            expect(near.games.filter(({ localDate }) => localDate === '2025-05-14').map(({ id }) => id)).toEqual([stored?.id]);
        })
    );

    it.effect('puts an imported squad of the first chat over a live one of the second, never the other way round', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-over-fc';
            const first = yield* load(slug);
            const game = first.games.find(({ localDate }) => localDate === '2025-05-12');
            const sessionId = requiredId(game?.id);
            yield* db
                .insert(telegramChat)
                .values({ chatId: BigInt(secondChat) - 1n, communityId: first.communityId, kind: ChatKindEnum.SUPERGROUP, title: 'Second' })
                .onConflictDoNothing();
            yield* db.delete(lineupEntry).where(eq(lineupEntry.sessionId, sessionId));
            yield* db.insert(lineupEntry).values([
                {
                    sessionId,
                    chatId: secondChat - 1,
                    messageId: 7,
                    teamOrdinal: 1,
                    position: 1,
                    raw: 'Живой',
                    resolvedBy: EntryResolutionEnum.GUEST
                },
                {
                    sessionId,
                    chatId: secondChat - 1,
                    messageId: 7,
                    teamOrdinal: 2,
                    position: 1,
                    raw: 'Другой',
                    resolvedBy: EntryResolutionEnum.GUEST
                }
            ]);
            yield* db.insert(messageRef).values({
                chatId: BigInt(secondChat) - 1n,
                messageId: 7,
                purpose: MessagePurposeEnum.LINEUP,
                entityType: 'session',
                entityId: sessionId
            });
            const { entries } = yield* load(slug, {
                messages: [pollOn(91, '2025-06-04')],
                pollIds: new Map([[91, `${slug}-s-9`]]),
                chatId: secondChat - 1
            });

            expect(entries.filter(entry => entry.date === '2025-05-12').map(({ raw, chatId }) => [raw, chatId])).toEqual([
                ['Я', null],
                ['Гонзо', null],
                ['Олег', null],
                ['Семён', null]
            ]);
        })
    );

    it.effect('keeps a live squad of the second chat when the export has another one', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'two-keep-live-fc';
            const chatId = secondChat - 2;
            const second = { ...wednesdayPosts(slug), chatId };
            const first = yield* load(slug, second);
            const sessionId = requiredId(first.games.find(({ localDate }) => localDate === '2025-05-07')?.id);
            yield* db
                .insert(telegramChat)
                .values({ chatId: BigInt(chatId), communityId: first.communityId, kind: ChatKindEnum.SUPERGROUP, title: 'Second' });
            yield* db.delete(lineupEntry).where(eq(lineupEntry.sessionId, sessionId));
            yield* db.insert(lineupEntry).values({
                sessionId,
                chatId,
                messageId: 700,
                teamOrdinal: 1,
                position: 1,
                raw: 'Живой',
                resolvedBy: EntryResolutionEnum.GUEST
            });
            yield* db.insert(messageRef).values({
                chatId: BigInt(chatId),
                messageId: 700,
                purpose: MessagePurposeEnum.LINEUP,
                entityType: 'session',
                entityId: sessionId
            });
            const { entries } = yield* load(slug, second);

            expect(entries.filter(({ date }) => date === '2025-05-07').map(({ raw }) => raw)).toEqual(['Живой']);
        })
    );

    it.effect('keeps votes in a bot poll of the second chat out of the evidence of the first', () =>
        Effect.gen(function* () {
            const linkEvidenceService = yield* LinkEvidenceService;
            const db = yield* DbService;
            const slug = 'two-evidence-fc';
            const { communityId, games } = yield* load(slug, wednesdayPosts(slug));
            const monday = requiredId(games.find(({ localDate }) => localDate === '2025-05-12')?.id);
            const late = yield* accountPerson(ids.late);
            yield* db
                .insert(telegramPoll)
                .values({ pollId: `${slug}-bot`, chatId: BigInt(secondChat), messageId: 77, sessionId: monday, options: ['in', 'out'] });
            yield* db.insert(pollVote).values({
                pollId: `${slug}-bot`,
                tgUserId: BigInt(ids.late),
                sessionId: monday,
                choice: VoteChoiceEnum.YES,
                votedAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-12T10:00:00Z'))
            });
            const yesOn = (isMain: boolean) =>
                linkEvidenceService
                    .load(communityId, isMain)
                    .pipe(Effect.map(({ squads }) => squads.find(squad => squad.sessionId === monday)?.yes?.has(late)));

            const mainVote = yield* yesOn(true);
            expect(mainVote).toBe(false);
            const otherVote = yield* yesOn(false);
            expect(otherVote).toBe(true);
        })
    );
});

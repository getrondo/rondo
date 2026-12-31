import { expect, layer } from '@effect/vitest';
import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import { Access } from '@rondo/core/access/admin-access';
import { createSession } from '@rondo/core/sessions/session.service';
import { proposeAs, teamsActionAsOwner } from '@rondo/core/testing/confirm-action';
import { seedCommunity, seedConfig } from '@rondo/core/testing/seed-community';
import { telegramAccount } from '@rondo/db/schema/identity.schema';
import { community, membership } from '@rondo/db/schema/org.schema';
import { processedUpdate, telegramPoll } from '@rondo/db/schema/platform.schema';
import { session, signup } from '@rondo/db/schema/scheduling.schema';
import { venue } from '@rondo/db/schema/venue.schema';
import { Db } from '@rondo/db/service/db.service';
import { testDbLayer } from '@rondo/db/testing/test-db.layer';
import { TelegramService } from '@rondo/telegram';
import { refusal, makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';

import { requestDeadline } from '../src/context/constant/request-deadline.constant.ts';
import { handleUpdate } from '../src/handle-update';

import { groupPoll, keyboardOf } from './support/conversation';
import { chatRow, linkGroup } from './support/groups';

import type { Update } from 'grammy/types';

const owner = { id: 42, is_bot: false, first_name: 'Alex', language_code: 'uk' };
const player = { id: 77, is_bot: false, first_name: 'Ivan', language_code: 'ru' };
const groupChat = { id: -100_500, type: 'supergroup' as const, title: 'Football' };
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };

let modelCalls = 0;
let place = '';
const model = new MockLanguageModelV4({
    doGenerate: async () => {
        modelCalls += 1;

        return await Promise.resolve(
            modelCalls === 1
                ? {
                      content: [
                          {
                              type: 'tool-call' as const,
                              toolCallId: 'call-1',
                              toolName: 'propose_create_session',
                              input: JSON.stringify({ localDate: '2026-12-04', localTime: '19:30', capacityMax: 14, announce: true })
                          }
                      ],
                      finishReason: { unified: 'tool-calls' as const, raw: 'tool_use' },
                      usage,
                      warnings: []
                  }
                : {
                      content: [{ type: 'text' as const, text: isNotEmptyString(place) ? place : 'Гра готова до підтвердження.' }],
                      finishReason: { unified: 'stop' as const, raw: 'end_turn' },
                      usage,
                      warnings: []
                  }
        );
    }
});

type Incoming = NonNullable<Update['message']>;
let updateId = 1;
const nextUpdate = (body: Omit<Update, 'update_id'>): Update => {
    updateId += 1;

    return { update_id: updateId, ...body };
};
const message = (from: typeof owner, chat: Incoming['chat'], text: string) =>
    nextUpdate({ message: { message_id: updateId, date: 1_764_500_000, chat, from, text } });

const privateMessage = () => message(player, { id: player.id, type: 'private', first_name: player.first_name }, 'hi');

const deliver = (update: Update) => handleUpdate(update).pipe(Effect.flatMap(Option.getOrElse(() => Effect.void)));
const confirm = (data: string) =>
    deliver(
        nextUpdate({
            callback_query: {
                id: `cb-${data}`,
                from: owner,
                chat_instance: 'x',
                data,
                message: { message_id: 9, date: 0, chat: { id: owner.id, type: 'private', first_name: 'Alex' } }
            }
        })
    );
const confirmAction = (communityId: string, action: Parameters<typeof proposeAs>[2]) =>
    TestClock.adjust('3 seconds').pipe(
        Effect.andThen(proposeAs(communityId, BigInt(owner.id), action)),
        Effect.flatMap(actionId => confirm(`act:${actionId}:y`))
    );
const groupUpdate = (from: typeof owner, chatId: number, body: Partial<Omit<Incoming, 'chat'>>) =>
    nextUpdate({
        message: {
            message_id: updateId,
            date: 1_777_831_200,
            chat: { id: chatId, type: 'supergroup', title: 'Forum' },
            from,
            ...body
        }
    });
const organizerPoll = (question: string) => ({
    poll: groupPoll(`organizer-${question}`, question, ['+', '-'])
});
const inTopic = (topicId: number) => ({ message_thread_id: topicId, is_topic_message: true });
const replyThread = { message_thread_id: 55 };
const pollIn = Effect.fn('test.pollIn')(function* (chatId: number) {
    const db = yield* Db;
    const [row] = yield* db
        .select()
        .from(telegramPoll)
        .where(eq(telegramPoll.chatId, BigInt(chatId)));

    return { pollId: row?.pollId ?? '', sessionId: row?.sessionId ?? '' };
});
const vote = (pollId: string, user: typeof owner, optionIds: number[]) =>
    TestClock.adjust('3 seconds').pipe(
        Effect.andThen(deliver(nextUpdate({ poll_answer: { poll_id: pollId, user, option_ids: optionIds, option_persistent_ids: [] } })))
    );
const promoteIn = Effect.fn('test.promoteIn')(function* (chatId: number, communityId: string, venueId: string | null) {
    const game = { localDate: '2026-12-04', localTime: '19:30', venueId, capacityMax: 1, title: null, announce: true };
    yield* confirmAction(communityId, { _tag: 'create_session', ...game });
    const { pollId, sessionId } = yield* pollIn(chatId);
    yield* vote(pollId, owner, [0]);
    yield* vote(pollId, player, [0]);
    yield* vote(pollId, owner, []);

    return sessionId;
});

const testLayer = Layer.mergeAll(testDbLayer, AiGateway.layerFor(model), Access.layerFor([BigInt(owner.id)]));

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const callsTo = (chatId: number) => recorder.calls.filter(call => call.payload.chat_id === chatId);

    return { recorder, callsTo };
});

layer(testLayer, { timeout: 60_000 })('telegram webhook updates', it => {
    it.effect('lets the owner create a game through the assistant, confirm it and collect sign-ups', () =>
        record(function* ({ recorder }) {
            const db = yield* Db;
            const { communityId } = yield* seedCommunity(seedConfig('e2e-fc'));

            yield* linkGroup(communityId, { chatId: groupChat.id }, owner.id);
            yield* deliver(
                message(
                    owner,
                    { id: owner.id, type: 'private', first_name: owner.first_name },
                    'створи гру в пʼятницю 4 грудня о 19:30 на 14 людей і оголоси'
                )
            );
            const proposal = recorder.calls.find(call => call.method === 'sendMessage' && isDefined(call.payload.reply_markup));
            const keyboard = keyboardOf(proposal?.payload.reply_markup);
            const confirmData = keyboard[0]?.[0]?.callback_data ?? '';

            yield* confirm(confirmData);
            const [created] = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const poll = recorder.calls.find(call => call.method === 'sendPoll');
            const [stored] = yield* db
                .select({ pollId: telegramPoll.pollId })
                .from(telegramPoll)
                .where(eq(telegramPoll.sessionId, created?.id ?? ''));
            const answer = nextUpdate({
                poll_answer: { poll_id: stored?.pollId ?? '', user: player, option_ids: [0], option_persistent_ids: ['in'] }
            });
            yield* deliver(answer);
            yield* deliver(answer);
            const signups = yield* db
                .select()
                .from(signup)
                .where(eq(signup.sessionId, created?.id ?? ''));

            expect(String(proposal?.payload.text)).toContain('➕ Нова гра: Пт 04.12 19:30, мінімум 10 місць, 14 місць');
            expect(confirmData).toMatch(/^act:[\da-f-]{36}:y$/u);
            expect(created).toMatchObject({ localDate: '2026-12-04', capacityMin: 10, capacityMax: 14, status: 'open' });
            expect(poll?.payload).toMatchObject({ chat_id: groupChat.id });
            expect(recorder.calls.some(call => call.method === 'editMessageText' && String(call.payload.text).includes('Виконано'))).toBe(
                true
            );
            expect(signups.map(row => row.status)).toEqual(['in']);
        })
    );

    it.effect('answers members who are not admins without calling the model', () =>
        record(function* ({ recorder }) {
            const before = modelCalls;

            yield* handleUpdate(message(player, { id: player.id, type: 'private', first_name: player.first_name }, 'привет'));
            const reply = recorder.calls.at(-1);

            expect(modelCalls).toBe(before);
            expect(String(reply?.payload.text)).toContain('Пока я работаю с администраторами');
        })
    );

    it.effect('retries a failed update up to three times and ignores confirmations outside a private chat', () =>
        record(function* ({ recorder }) {
            const db = yield* Db;
            const failing = message(player, { id: player.id, type: 'private', first_name: player.first_name }, 'boom');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Too many requests', { error_code: 429 }));
            const exits = yield* Effect.all(Array.from({ length: 4 }, () => Effect.exit(handleUpdate(failing))));
            recorder.failures.delete('sendMessage');
            const [stored] = yield* db.select().from(processedUpdate).where(eq(processedUpdate.updateId, failing.update_id));
            const edits = recorder.calls.filter(call => call.method === 'editMessageText').length;
            yield* handleUpdate(
                nextUpdate({
                    callback_query: {
                        id: 'cb-2',
                        from: owner,
                        chat_instance: 'x',
                        data: 'act:00000000-0000-7000-8000-000000000000:y',
                        message: { message_id: 9, date: 0, chat: groupChat }
                    }
                })
            );

            expect(exits.map(exit => exit._tag)).toEqual(['Failure', 'Failure', 'Failure', 'Success']);
            expect(stored).toMatchObject({ attempts: 3, doneAt: null });
            expect(recorder.calls.filter(call => call.method === 'editMessageText')).toHaveLength(edits);
        })
    );

    it.effect('does not run an update that another attempt is still handling', () =>
        record(function* ({ recorder }) {
            const db = yield* Db;
            const update = message(player, { id: player.id, type: 'private', first_name: player.first_name }, 'привет');
            const at = new Date(0);
            yield* db.insert(processedUpdate).values({ updateId: update.update_id, at });
            const calls = recorder.calls.length;
            const error = yield* Effect.flip(handleUpdate(update));

            expect(error).toMatchObject({ _tag: 'UpdateInProgressError' });
            expect(recorder.calls).toHaveLength(calls);
        })
    );

    it.effect('asks the admin privately before a cancellation written in the group is applied', () =>
        record(function* ({ recorder }) {
            const db = yield* Db;
            const group = { id: -100_700, type: 'supergroup' as const, title: 'Third' };
            const { communityId } = yield* seedCommunity(seedConfig('cancel-fc'));
            const sessionId = yield* createSession({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2025-11-30',
                localTime: '19:00',
                venueId: null,
                capacityMax: null,
                title: null,
                actorPersonId: null
            });
            yield* linkGroup(communityId, { chatId: group.id }, owner.id);
            const before = recorder.calls.length;
            yield* handleUpdate(message(player, group, 'Сегодня отмена, дождь'));
            const ignored = recorder.calls.length;
            yield* handleUpdate(message(owner, group, 'Сегодня отмена, дождь'));
            const proposal = recorder.calls.at(-1);
            const [open] = yield* db.select().from(session).where(eq(session.id, sessionId));
            const keyboard = keyboardOf(proposal?.payload.reply_markup);
            yield* confirm(keyboard[0]?.[0]?.callback_data ?? '');
            const [done] = yield* db.select().from(session).where(eq(session.id, sessionId));

            expect(ignored).toBe(before);
            expect(proposal?.payload.chat_id).toBe(owner.id);
            expect(open?.status).toBe('open');
            expect(done).toMatchObject({ status: 'cancelled', cancelReason: 'weather' });
        })
    );

    it.effect('syncs members and proposes an unknown venue to the admin who posted the poll', () =>
        record(function* ({ recorder }) {
            const db = yield* Db;
            const group = { id: -100_600, type: 'supergroup' as const, title: 'Second' };
            const { communityId } = yield* seedCommunity(seedConfig('directory-fc'));
            const newcomer = { id: 88, is_bot: false, first_name: 'New' };
            const service = { message_id: 60, date: 1_777_831_200, chat: group, from: player };
            const pollOf = (from: typeof owner, question: string) =>
                nextUpdate({
                    message: {
                        ...service,
                        from,
                        ...organizerPoll(question)
                    }
                });
            yield* linkGroup(communityId, { chatId: group.id }, owner.id);
            yield* handleUpdate(
                nextUpdate({ message: { ...service, new_chat_members: [newcomer, { ...newcomer, id: 89, is_bot: true }] } })
            );
            yield* handleUpdate(nextUpdate({ message: { ...service, left_chat_member: newcomer } }));
            yield* handleUpdate(
                nextUpdate({
                    message: { ...service, venue: { title: 'Fake', address: 'x', location: { latitude: 1, longitude: 1 } } }
                })
            );
            place = 'Stadlau';
            yield* handleUpdate(pollOf(player, 'Понедельник, 4 мая, 19.00 Stadlau. 18 чел'));
            const beforeAdmin = recorder.calls.length;
            const callsBefore = modelCalls;
            const followUp = yield* handleUpdate(pollOf(owner, 'Понедельник, 4 мая, 19.00 Stadlau. 18 чел'));
            const callsDuring = modelCalls - callsBefore;
            yield* Option.getOrElse(followUp, () => Effect.void);
            const proposal = recorder.calls.slice(beforeAdmin).find(call => call.method === 'sendMessage');
            const keyboard = keyboardOf(proposal?.payload.reply_markup);
            yield* confirm(keyboard[0]?.[0]?.callback_data ?? '');
            place = 'Invented Arena';
            yield* deliver(pollOf(owner, 'Вторник, 5 мая, 19.00 Aspern. 18 чел'));
            const venues = yield* db.select().from(venue).where(eq(venue.communityId, communityId));
            const games = yield* db.select().from(session).where(eq(session.communityId, communityId)).orderBy(session.localDate);
            const members = yield* db
                .select({ tgUserId: telegramAccount.tgUserId, status: membership.status })
                .from(membership)
                .innerJoin(telegramAccount, eq(telegramAccount.personId, membership.personId))
                .where(eq(membership.communityId, communityId));

            expect(callsDuring).toBe(0);
            expect(proposal?.payload.chat_id).toBe(owner.id);
            expect(venues.map(row => row.name).toSorted()).toEqual(['North Arena', 'Park Field', 'Stadlau']);
            expect(games.map(game => game.venueId)).toEqual([venues.find(row => row.name === 'Stadlau')?.id, null]);
            expect(members.find(row => row.tgUserId === 88n)?.status).toBe('left');
            expect(members.some(row => row.tgUserId === 89n)).toBe(false);
        })
    );

    it.effect('follows joins and kicks from member updates and ignores bots', () =>
        record(function* () {
            const db = yield* Db;
            const group = { id: -100_800, type: 'supergroup' as const, title: 'Fourth' };
            const { communityId } = yield* seedCommunity(seedConfig('presence-fc'));
            yield* linkGroup(communityId, { chatId: group.id }, owner.id);
            const change = (id: number, status: 'member' | 'kicked', isBot = false) => {
                const user = { id, is_bot: isBot, first_name: 'U' };
                const member = status === 'kicked' ? { status, user, until_date: 0 } : { status, user };

                return nextUpdate({
                    chat_member: { chat: group, from: owner, date: 1, old_chat_member: { status: 'left', user }, new_chat_member: member }
                });
            };
            yield* handleUpdate(change(301, 'member'));
            yield* handleUpdate(change(302, 'member'));
            yield* handleUpdate(change(302, 'kicked'));
            yield* handleUpdate(change(303, 'member', true));
            const rows = yield* db
                .select({ id: telegramAccount.tgUserId, status: membership.status })
                .from(membership)
                .innerJoin(telegramAccount, eq(telegramAccount.personId, membership.personId))
                .where(eq(membership.communityId, communityId))
                .orderBy(telegramAccount.tgUserId);

            expect(rows).toEqual([
                { id: 301n, status: 'active' },
                { id: 302n, status: 'removed' }
            ]);
        })
    );

    it.effect('reads games only in the topic of a linked group and posts there', () =>
        record(function* ({ callsTo }) {
            const db = yield* Db;
            const chatId = -100_901;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('topic-fc'));
            yield* linkGroup(communityId, { chatId, topicId: 7 }, owner.id);
            yield* handleUpdate(groupUpdate(owner, chatId, organizerPoll('Понедельник, 4 мая, 19.00 Park')));
            yield* handleUpdate(groupUpdate(owner, chatId, { ...organizerPoll('Вторник, 5 мая, 19.00 Park'), ...replyThread }));
            yield* handleUpdate(groupUpdate(owner, chatId, { ...organizerPoll('Среда, 6 мая, 19.00 Park'), ...inTopic(9) }));
            const pin = { location: { latitude: 1, longitude: 1 }, address: 'x' };
            yield* handleUpdate(groupUpdate(owner, chatId, { venue: { title: 'Off topic', ...pin }, ...inTopic(9) }));
            yield* handleUpdate(groupUpdate(owner, chatId, { venue: { title: 'Games', ...pin }, ...inTopic(7) }));
            yield* handleUpdate(groupUpdate(player, chatId, { text: 'привет', ...inTopic(9) }));
            yield* handleUpdate(groupUpdate(owner, chatId, { ...organizerPoll('Четверг, 7 мая, 19.00 Park'), ...inTopic(7) }));
            const chat = yield* chatRow(chatId);
            const read = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const members = yield* db.select().from(membership).where(eq(membership.communityId, communityId));
            const venues = yield* db.select().from(venue).where(eq(venue.communityId, communityId));

            const sessionId = yield* promoteIn(chatId, communityId, venueIdByName.get('Park Field') ?? null);
            yield* confirmAction(communityId, { _tag: 'update_session', sessionId, localTime: '20:00', notify: true });
            yield* confirmAction(communityId, yield* teamsActionAsOwner(communityId, sessionId, null));
            yield* confirmAction(communityId, { _tag: 'cancel_session', sessionId, reason: 'weather', notify: true });
            const posts = callsTo(chatId).filter(call => call.method.startsWith('send'));

            expect(chat?.topicId).toBe(7);
            expect(read.map(row => row.localDate)).toEqual(['2026-05-07']);
            expect(members).toHaveLength(2);
            expect(venues.map(row => row.name).toSorted()).toEqual(['Games', 'North Arena', 'Park Field']);
            expect(posts.map(call => call.method)).toEqual([
                'sendPoll',
                'sendRichMessage',
                ...Array.from({ length: 4 }, () => 'sendMessage')
            ]);
            expect(posts.every(call => call.payload.message_thread_id === 7)).toBe(true);
        })
    );

    it.effect('addresses General, and a group without topics, without a topic id', () =>
        record(function* ({ callsTo }) {
            const db = yield* Db;
            const chatId = -100_902;
            const { communityId } = yield* seedCommunity(seedConfig('general-fc'));
            yield* linkGroup(communityId, { chatId }, owner.id);
            yield* handleUpdate(groupUpdate(owner, chatId, { ...organizerPoll('Понедельник, 4 мая, 19.00 Park'), ...inTopic(7) }));
            yield* handleUpdate(groupUpdate(owner, chatId, { ...organizerPoll('Вторник, 5 мая, 19.00 Park'), ...replyThread }));
            yield* handleUpdate(groupUpdate(owner, chatId, organizerPoll('Среда, 6 мая, 19.00 Park')));
            const chat = yield* chatRow(chatId);
            const read = yield* db.select().from(session).where(eq(session.communityId, communityId)).orderBy(session.localDate);
            expect(callsTo(chatId).some(call => call.method === 'sendRichMessage')).toBe(false);
            yield* confirmAction(communityId, { _tag: 'announce_session', sessionId: read[0]?.id ?? '' });
            const posts = callsTo(chatId);

            expect(chat?.topicId).toBe(null);
            expect(read.map(row => row.localDate)).toEqual(['2026-05-05', '2026-05-06']);
            expect(posts.map(call => call.method)).toContain('sendPoll');
            expect(posts.some(call => 'message_thread_id' in call.payload)).toBe(false);
        })
    );

    it.effect('writes to the group in the community language and to a user in theirs', () =>
        record(function* ({ callsTo }) {
            const db = yield* Db;
            const chatId = -100_903;
            const { communityId } = yield* seedCommunity(seedConfig('language-fc'));
            yield* db.update(community).set({ defaultLocale: 'ru' }).where(eq(community.id, communityId));
            yield* linkGroup(communityId, { chatId }, owner.id);
            yield* handleUpdate(groupUpdate(owner, chatId, { text: '/link language-fc' }));
            const sessionId = yield* promoteIn(chatId, communityId, null);
            yield* confirmAction(communityId, { _tag: 'cancel_session', sessionId, reason: 'weather', notify: true });
            const texts = callsTo(chatId)
                .filter(call => call.method === 'sendMessage')
                .map(call => String(call.payload.text ?? call.payload.question));

            expect(JSON.stringify(callsTo(chatId)[0]?.payload)).toContain('Играю');
            const edits = callsTo(chatId).filter(call => call.method === 'editMessageText');
            expect(JSON.stringify(edits[0]?.payload.rich_message)).toContain('Кто играет · 1');
            expect(edits.at(-1)?.payload.rich_message).toMatchObject({ html: '<p><b>❌ Игра отменена</b></p><p>Пт 04.12 19:30</p>' });
            expect(texts.some(entry => entry.includes('освободилось место'))).toBe(true);
            expect(texts.at(-1)).toContain('Отменено: Пт 04.12 19:30');
            expect(texts.at(-1)).toContain('погода');
            expect(String(callsTo(owner.id).at(-1)?.payload.text)).toContain('Виконано');
        })
    );
});

layer(testLayer, { timeout: 60_000 })('request deadlines', it => {
    it.effect('shares one deadline with follow-up work and runs cleanup before timing out', () =>
        record(function* () {
            const within = yield* requestDeadline;
            yield* TestClock.adjust('49 seconds');
            const cleaned = yield* Deferred.make<boolean>();
            const work = Effect.never.pipe(Effect.ensuring(Deferred.succeed(cleaned, true)));
            const fiber = yield* Effect.forkChild(Effect.flip(within(work)));
            yield* TestClock.adjust('1 second');
            const didCleanUp = yield* Deferred.isDone(cleaned);
            expect(didCleanUp).toBe(true);
            expect((yield* Fiber.join(fiber))._tag).toBe('TimeoutError');
            expect((yield* Effect.flip(within(Effect.void)))._tag).toBe('TimeoutError');
        })
    );

    it.effect('releases an interrupted update before a send and suppresses replay during a send', () =>
        record(function* ({ recorder }) {
            const telegram = yield* TelegramService;
            const db = yield* Db;
            const interrupt = (update: Update) =>
                Effect.gen(function* () {
                    const within = yield* requestDeadline;
                    const started = yield* Deferred.make<boolean>();
                    const pending = handleUpdate(update).pipe(
                        Effect.provideService(TelegramService, {
                            ...telegram,
                            call: () => Deferred.succeed(started, true).pipe(Effect.andThen(Effect.never))
                        })
                    );
                    const fiber = yield* Effect.forkChild(Effect.flip(within(pending)));
                    yield* Deferred.await(started);
                    yield* TestClock.adjust('50 seconds');
                    expect((yield* Fiber.join(fiber))._tag).toBe('TimeoutError');
                    yield* handleUpdate(update);
                    const [row] = yield* db.select().from(processedUpdate).where(eq(processedUpdate.updateId, update.update_id));

                    return row;
                });
            const callback = nextUpdate({ callback_query: { id: 'timeout', from: player, chat_instance: 'x', data: 'other' } });
            const retry = yield* interrupt(callback);
            expect(retry?.attempts).toBe(2);
            expect(retry?.doneAt).toBeInstanceOf(Date);
            const before = recorder.calls.length;
            const sent = yield* interrupt(privateMessage());
            expect(sent?.attempts).toBe(1);
            expect(sent?.doneAt).toBeInstanceOf(Date);
            expect(recorder.calls).toHaveLength(before);
        })
    );

    it.effect('does not replay a private send after a lost response', () =>
        record(function* ({ recorder }) {
            const update = privateMessage();
            const before = recorder.calls.length;
            recorder.failures.set('sendMessage', new Error('socket hang up'));
            const failure = yield* Effect.flip(handleUpdate(update)).pipe(
                Effect.ensuring(Effect.sync(() => recorder.failures.delete('sendMessage')))
            );
            yield* handleUpdate(update);

            expect(failure).toMatchObject({ isUncertain: true });
            expect(recorder.calls).toHaveLength(before + 1);
        })
    );
});

import { layer, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { ChatPurposeEnum } from '@rondo/contracts';
import { CommunityService, TeamDraftService } from '@rondo/core';
import { linkGroup } from '@rondo/core/testing';
import { DbService, community, processedUpdate, membership, telegramChat, teamDraft } from '@rondo/db';
import { recordingTest, makeRecorder, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { handleUpdate } from '../../src/update/handler/handle-update.handler.ts';
import { groupFixture } from '../@generic/constant/group-fixture.constant.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const full = { can_pin_messages: true };

const write = ({
    chatId,
    from,
    text,
    topic
}: {
    readonly chatId: number;
    readonly from: number;
    readonly text: string;
    readonly topic?: number;
}) =>
    deliver({
        message: {
            message_id: 1,
            date: 1_795_680_000,
            chat: groupFixture.groupOf(chatId),
            from: { id: from, is_bot: false, first_name: `Admin ${from}` },
            text,
            ...(isDefined(topic) ? { message_thread_id: topic, is_topic_message: true } : {})
        }
    });

const migrate = (from: number, to: number, adminId: number) =>
    deliver({
        message: {
            message_id: 5,
            date: 0,
            chat: { id: from, type: 'group', title: 'Games' },
            from: { id: adminId, is_bot: false, first_name: `Admin ${adminId}` },
            migrate_to_chat_id: to
        }
    });

const record = recordingTest(() => {
    const titles = new Map<unknown, string>();
    const recorder = makeRecorder((method, payload, fallback) =>
        method === 'getChat' && titles.has(payload.chat_id)
            ? { id: payload.chat_id, type: 'group', title: titles.get(payload.chat_id) }
            : fallback()
    );
    // Reading the title is no write
    const sentTo = (chatId: number) => recorder.calls.filter(call => call.payload.chat_id === chatId && call.method !== 'getChat');
    const season = Effect.fn('test.groupSeason')(function* (
        slug: string,
        adminId: number,
        chats: Parameters<typeof groupFixture.seedGroups>[2]
    ) {
        const seeded = yield* seasonFixture.seedSeason(slug, { groupChatId: null, adminId });
        yield* groupFixture.seedGroups({ communityId: seeded.communityId, slug }, adminId, chats);

        return { ...seeded, admin: conversation(recorder, adminNumbered(adminId)) };
    });

    return { recorder, titles, sentTo, season };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('the bot is added to a group', it => {
    it.effect('asks the approver privately, links a known group on yes and keeps writing only to the approver', () =>
        record(function* ({ season, recorder, sentTo }) {
            const db = yield* DbService;
            const chatId = -41_001;
            const { communityId, admin } = yield* season('groups-yes', 4101, [groupFixture.knownChat(chatId)]);
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'administrator', rights: full });
            const asked = admin.screen();
            const before = yield* groupFixture.chatRow(chatId);
            yield* admin.tap('✅ Так, підключити');
            const linked = admin.screen();
            const row = yield* groupFixture.chatRow(chatId);
            const [live] = yield* db.select({ since: community.liveSince }).from(community).where(eq(community.id, communityId));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати опитування мені');

            expect(asked.text).toContain('👋 Мене додали в «Games». Це основна група ігор. Я там нічого не пишу.');
            expect(recorded.labelsOf(asked)).toEqual(['✅ Так, підключити', '🧵 Обрати тему', '✖️ Ні']);
            expect(before).toBeUndefined();
            expect(linked.text).toContain('✅ «Games» підключено. У групу нічого не надіслано.');
            expect(linked.text).toContain('Режим: тільки мені.');
            expect(row).toMatchObject({ purpose: 'main', isPosting: false, isMentioning: false, topicId: null });
            expect(live?.since).toBeInstanceOf(Date);
            expect(recorded.pollsTo(recorder, 4101)).toHaveLength(1);
            expect(sentTo(chatId)).toEqual([]);
        })
    );

    it.effect('propagates a failed chat lookup without saying the bot left the group', () =>
        record(function* ({ season, recorder }) {
            const { admin } = yield* season('groups-offline', 4198, [groupFixture.knownChat(-41_098)]);
            yield* groupFixture.botIs({ chatId: -41_098, from: 'left', to: 'administrator', rights: full });
            const before = admin.screen();
            const lookup = (error: Error) => {
                recorder.failures.set('getChat', error);
                return Effect.flip(admin.tap('✅ Так, підключити')).pipe(
                    Effect.ensuring(Effect.sync(() => recorder.failures.delete('getChat')))
                );
            };
            const offline = yield* lookup(new Error('offline'));
            const limited = yield* lookup(refusal('getChat', 'Too many requests', { error_code: 429, parameters: { retry_after: 60 } }));
            const untimed = yield* lookup(refusal('getChat', 'Too many requests', { error_code: 429 }));

            expect(offline).toMatchObject({ _tag: 'TelegramApiError', isUncertain: true });
            expect(limited).toMatchObject({ isRateLimited: true, retryAfterSeconds: 60 });
            expect(untimed).toMatchObject({ isRateLimited: true, retryAfterSeconds: null });
            expect(admin.screen()).toEqual(before);
        })
    );

    it.effect('links nothing on no and offers to leave', () =>
        record(function* ({ season, sentTo }) {
            const chatId = -41_011;
            const { admin } = yield* season('groups-no', 4111, [groupFixture.knownChat(chatId)]);
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'member' });
            const asked = admin.screen();
            yield* admin.tap('✖️ Ні');
            const declined = admin.screen();
            yield* admin.tap('🚪 Вийти з групи');

            expect(asked.text).toContain('⚠️ У «Games» мені бракує права: закріплювати повідомлення.');
            expect(declined.text).toContain('Гаразд, «Games» не підключено.');
            expect(yield* groupFixture.chatRow(chatId)).toBeUndefined();
            expect(sentTo(chatId).map(call => call.method)).toEqual(['leaveChat']);
            expect(admin.screen().text).toBe('🚪 Вийшов із групи.');
        })
    );

    it.effect('takes the topic from the next message of the approver and of nobody else', () =>
        record(function* ({ season, sentTo }) {
            const chatId = -41_021;
            const { communityId, admin } = yield* season('groups-topic', 4121, [groupFixture.knownChat(chatId)]);
            yield* seasonFixture.grantOrganizer(communityId, 4122);
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'administrator', rights: full });
            yield* admin.tap('🧵 Обрати тему');
            const prompt = admin.screen().text;
            yield* write({ chatId, from: 4122, text: 'тут', topic: 3 });
            const early = yield* groupFixture.chatRow(chatId);
            yield* write({ chatId, from: 4121, text: 'тут', topic: 8 });
            const bound = yield* groupFixture.chatRow(chatId);
            yield* write({ chatId, from: 4121, text: 'і тут', topic: 9 });

            expect(prompt).toContain('🧵 Напиши будь-що в потрібній темі групи «Games»');
            expect(early).toBeUndefined();
            expect(bound).toMatchObject({ topicId: 8, isPosting: false });
            expect((yield* groupFixture.chatRow(chatId))?.topicId).toBe(8);
            expect(admin.screen().text).toContain('✅ «Games» підключено разом із темою.');
            expect(sentTo(chatId)).toEqual([]);
        })
    );

    it.effect('tells the owner about a few unknown groups a day, once each, stores nothing it hears there and leaves with one tap', () =>
        record(function* ({ season, recorder, sentTo }) {
            const db = yield* DbService;
            const chatId = -41_031;
            const { admin } = yield* season('groups-unknown', 4131, []);
            const owner = conversation(recorder, adminNumbered(42));
            const ownerBefore = owner.seen().length;
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'member', rights: { title: 'Strangers' } });
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'member', rights: { title: 'Strangers' } });
            const told = owner.seen().slice(ownerBefore);
            const rows = (yield* db.select().from(processedUpdate)).length;
            const people = (yield* db.select().from(membership)).length;
            yield* write({ chatId, from: 4131, text: 'Понеділок, 4 травня, 19.00 Park' });
            yield* write({ chatId, from: 4131, text: '/link groups-unknown' });
            yield* handleUpdate({
                update_id: 790_001,
                chat_member: {
                    chat: groupFixture.groupOf(chatId),
                    new_chat_member: { status: 'member', user: { id: 77_001, is_bot: false, first_name: 'X' } }
                }
            });
            const rowsAfter = (yield* db.select().from(processedUpdate)).length;
            yield* owner.tap('🚪 Вийти з групи');
            yield* Effect.all(
                Array.from([1, 2, 3, 4], index =>
                    groupFixture.botIs({ chatId: chatId - index, from: 'left', to: 'member', rights: { title: 'Strangers' } })
                ),
                { concurrency: 1 }
            );

            expect(told.map(message => message.text)).toEqual([
                '❓ Мене додали в незнайому групу «Strangers». Я там нічого не пишу й не читаю.'
            ]);
            expect(admin.screen().text).toBe('');
            expect(rowsAfter).toBe(rows);
            expect((yield* db.select().from(membership)).length).toBe(people);
            expect(yield* groupFixture.chatRow(chatId)).toBeUndefined();
            expect(sentTo(chatId).map(call => call.method)).toEqual(['leaveChat']);
            expect(owner.seen().length - ownerBefore).toBe(3);
        })
    );

    it.effect('reports lost rights and a removal, and falls back to the private chat', () =>
        record(function* ({ season, sentTo }) {
            const chatId = -41_041;
            const { admin } = yield* season('groups-removed', 4141, [groupFixture.knownChat(chatId)]);
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'administrator', rights: full });
            yield* admin.tap('✅ Так, підключити');
            yield* admin.tap('📣 Писати в групу після мого ✅');
            const on = yield* groupFixture.chatRow(chatId);
            yield* groupFixture.botIs({ chatId, from: 'administrator', to: 'administrator', rights: { can_pin_messages: false } });
            const noPin = admin.screen().text;
            const stillOn = yield* groupFixture.chatRow(chatId);
            yield* groupFixture.botIs({ chatId, from: 'administrator', to: 'member' });
            const demoted = admin.screen().text;
            const off = yield* groupFixture.chatRow(chatId);
            yield* admin.tap('👥 Відкрити налаштування групи');
            yield* admin.tap('📣 Писати в групу після мого ✅');
            yield* groupFixture.botIs({ chatId, from: 'member', to: 'kicked' });
            const removed = admin.screen().text;
            yield* admin.type('/newgame');

            expect(on?.isPosting).toBe(true);
            expect(noPin).toContain('⚠️ У «Games» мені бракує права: закріплювати повідомлення.');
            expect(stillOn?.isPosting).toBe(true);
            expect(demoted).toContain('📴 У «Games» я більше не адміністратор. Тепер пишу тільки тобі.');
            expect(off?.isPosting).toBe(false);
            expect(removed).toBe('📴 Мене прибрали з «Games». Тепер пишу тільки тобі.');
            expect((yield* groupFixture.chatRow(chatId))?.isPosting).toBe(false);
            expect(recorded.labelsOf(admin.screen()).join(' ')).toContain('✅ Надіслати опитування мені');
            expect(sentTo(chatId)).toEqual([]);
        })
    );

    it.effect('lets only the approver open a group, lets every admin close it, and unlinks a wrong group with one tap', () =>
        record(function* ({ season, titles, recorder, sentTo }) {
            const communityService = yield* CommunityService;

            const [chatId, second] = [-41_051, -41_052];
            const { communityId, admin } = yield* season('groups-switch', 4151, [
                groupFixture.knownChat(chatId),
                groupFixture.knownChat(second, { title: 'Second', purpose: ChatPurposeEnum.OTHER, weekdays: ['wed'] })
            ]);
            titles.set(second, 'Second');
            yield* seasonFixture.grantOrganizer(communityId, 4152);
            const other = conversation(recorder, adminNumbered(4152));
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'administrator', rights: full });
            yield* admin.tap('✅ Так, підключити');
            yield* groupFixture.botIs({ chatId: second, from: 'left', to: 'administrator', rights: full });
            yield* admin.tap('✅ Так, підключити');
            yield* other.type('/menu');
            yield* other.tap('👥 Групи');
            yield* other.tap('Games');
            yield* other.tap('📣 Писати в групу після мого ✅');
            const refused = yield* groupFixture.chatRow(chatId);
            yield* admin.type('/menu');
            yield* admin.tap('👥 Групи');
            yield* admin.tap('Games');
            yield* admin.tap('📣 Писати в групу після мого ✅');
            const opened = yield* communityService.linkedChatsOf(communityId);
            yield* other.type('/menu');
            yield* other.tap('👥 Групи');
            yield* other.tap('Games');
            yield* other.tap('👤 Писати тільки мені');
            const closed = yield* groupFixture.chatRow(chatId);
            yield* admin.tap('✂️ Відключити групу');

            expect(refused?.isPosting).toBe(false);
            expect(opened.map(chat => [chat.title, chat.purpose, chat.isPosting])).toEqual([
                ['Games', 'main', true],
                ['Second', 'other', false]
            ]);
            expect(closed?.isPosting).toBe(false);
            expect(admin.screen().text).toContain('✂️ «Games» відключено.');
            expect(yield* groupFixture.chatRow(chatId)).toBeUndefined();
            expect((yield* groupFixture.chatRow(second))?.purpose).toBe('other');
            expect(sentTo(chatId)).toEqual([]);
        })
    );

    it.effect('tells the owner when the approver never opened the bot', () =>
        record(function* ({ season, recorder, sentTo }) {
            const chatId = -41_061;
            yield* season('groups-unheard', 4161, [groupFixture.knownChat(chatId)]);
            recorder.failures.set(
                'sendMessage',
                refusal('sendMessage', 'Forbidden: bot can not initiate conversation', { error_code: 403 })
            );
            const before = recorder.calls.length;
            yield* groupFixture.botIs({ chatId, from: 'left', to: 'administrator', rights: full });
            recorder.failures.delete('sendMessage');
            const tried = recorder.calls.slice(before).filter(call => call.method === 'sendMessage');

            expect(tried.map(call => call.payload.chat_id)).toEqual([4161, 42]);
            expect(String(tried[1]?.payload.text)).toContain('⚠️ Організатор недоступний для бота. У групу нічого не надіслано.');
            expect(yield* groupFixture.chatRow(chatId)).toBeUndefined();
            expect(sentTo(chatId)).toEqual([]);
        })
    );

    it.effect('follows a known group that becomes a supergroup before it is linked', () =>
        record(function* ({ season, recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* season('groups-migrate', 4171, [groupFixture.knownChat(-4171, { topicId: 6 })]);
            yield* migrate(-4171, -41_071, 4171);
            const admin = conversation(recorder, adminNumbered(4171));
            yield* groupFixture.botIs({ chatId: -41_071, from: 'left', to: 'administrator', rights: full });
            yield* admin.tap('✅ Так, підключити');
            const [row] = yield* db.select().from(telegramChat).where(eq(telegramChat.communityId, communityId));

            expect(row).toMatchObject({ chatId: -41_071n, purpose: 'main', topicId: 6 });
        })
    );

    it.effect('raises no alarm when the membership of the new supergroup comes before the move, and asks about it then', () =>
        record(function* ({ season, recorder }) {
            const { admin } = yield* season('groups-migrate-late', 4172, [groupFixture.knownChat(-4172)]);
            // The notices of the unknown groups above no longer count, so an alarm would go out
            yield* testClock.advanceNow(25 * 60 * 60_000);
            const owner = conversation(recorder, adminNumbered(42));
            const before = owner.seen().length;
            yield* groupFixture.botIs({ chatId: -41_072, from: 'left', to: 'administrator', rights: full });
            const early = admin.screen().text;
            yield* migrate(-4172, -41_072, 4172);
            const asked = admin.screen();
            yield* admin.tap('✅ Так, підключити');

            expect(early).toBe('');
            expect(owner.seen()).toHaveLength(before);
            expect(asked.text).toContain('👋 Мене додали в «Games»');
            expect((yield* groupFixture.chatRow(-41_072))?.purpose).toBe('main');
        })
    );

    it.effect('keeps the switch of a linked group that becomes a supergroup and tells the approver', () =>
        record(function* ({ season }) {
            const { communityId, admin } = yield* season('groups-migrate-linked', 4173, [groupFixture.knownChat(-4173)]);
            yield* linkGroup(communityId, { chatId: -4173, title: 'Games' }, 4173);
            yield* groupFixture.botIs({ chatId: -41_073, from: 'left', to: 'administrator', rights: full });
            const early = admin.screen().text;
            yield* migrate(-4173, -41_073, 4173);

            expect(early).toBe('');
            expect(admin.screen().text).toBe('🔁 «Games» стала супергрупою. Налаштування ті самі, у групу нічого не надіслано.');
            expect((yield* groupFixture.chatRow(-41_073))?.isPosting).toBe(true);
        })
    );

    it.effect('shows and stores the real title, warns when the settings name it otherwise and lists what is not linked yet', () =>
        record(function* ({ season, titles, recorder }) {
            const { admin } = yield* season('groups-title', 4174, [groupFixture.knownChat(-41_074, { title: 'Football' })]);
            titles.set(-41_074, '<b>Other</b>');
            yield* admin.type('/menu');
            yield* admin.tap('👥 Групи');
            const listed = recorded.labelsOf(admin.screen());
            yield* admin.tap('➕ Football');
            const asked = admin.screen().text;
            yield* admin.tap('✅ Так, підключити');
            recorder.failures.set('getChat', refusal('getChat', 'Forbidden: bot is blocked', { error_code: 403 }));
            yield* admin.press('g:y:-41074');
            recorder.failures.delete('getChat');

            expect(listed).toContain('➕ Football');
            expect(asked).toContain('👋 Мене додали в «&lt;b&gt;Other&lt;/b&gt;».');
            expect(asked).toContain('⚠️ У налаштуваннях вона називається «Football». Перевір, чи це та група.');
            expect(yield* groupFixture.chatRow(-41_074)).toMatchObject({ title: '<b>Other</b>', kind: 'group' });
            expect(admin.screen().text).toContain('Мене немає в «Football». Спершу додай мене в групу.');
        })
    );

    it.effect('can give up the topic, and takes it only while the sender is still the approver', () =>
        record(function* ({ season }) {
            const chatId = -41_075;
            const { communityId, admin } = yield* season('groups-topic-off', 4175, [groupFixture.knownChat(chatId)]);
            yield* admin.press(`g:t:${chatId}`);
            const prompt = admin.screen();
            yield* admin.tap('✖️ Не треба');
            yield* write({ chatId, from: 4175, text: 'тут', topic: 4 });
            const given = yield* groupFixture.chatRow(chatId);
            yield* admin.press(`g:t:${chatId}`);
            yield* linkGroup(communityId, { chatId: -41_076, title: 'Elsewhere', purpose: ChatPurposeEnum.OTHER }, 42);
            yield* write({ chatId, from: 4175, text: 'тут', topic: 4 });
            const replaced = yield* groupFixture.chatRow(chatId);
            yield* linkGroup(communityId, { chatId, title: 'Games', topicId: 4 }, 4175);
            yield* admin.press(`g:t:${chatId}`);
            yield* write({ chatId, from: 4175, text: 'Понеділок', topic: 9 });

            expect(prompt.text).toContain('анонімний адміністратор');
            expect(given).toBeUndefined();
            expect(replaced).toBeUndefined();
            expect((yield* groupFixture.chatRow(chatId))?.topicId).toBe(9);
        })
    );

    it.effect('preselects the group whose usual day it is while no game was posted yet', () =>
        record(function* ({ season }) {
            const { communityId, admin } = yield* season('groups-days', 4181, [
                groupFixture.knownChat(-41_081, { weekdays: ['mon'] }),
                groupFixture.knownChat(-41_082, { title: 'Second', purpose: ChatPurposeEnum.OTHER, weekdays: ['fri'] })
            ]);
            yield* linkGroup(communityId, { chatId: -41_081, title: 'Games' });
            yield* linkGroup(communityId, { chatId: -41_082, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            yield* admin.type('/newgame');

            expect(recorded.labelsOf(admin.screen())).toContain('✅ Надіслати в «Second»');
        })
    );

    it.effect('tells the sender privately when a squad typed in the group is not stored', () =>
        record(function* ({ recorder, sentTo }) {
            const teamDraftService = yield* TeamDraftService;
            const db = yield* DbService;
            const chatId = -41_091;
            const game = yield* teamsGame('groups-squad', { groupChatId: chatId, adminId: 4191, players: 8 });
            yield* teamDraftService.open(game.communityId, game.sessionId, null);
            yield* db
                .update(teamDraft)
                .set({ publishToken: '00000000-0000-7000-8000-000000000000', publishAt: new Date('2026-11-26T09:00:00Z') })
                .where(eq(teamDraft.sessionId, game.sessionId));
            yield* deliver({
                message: {
                    message_id: 61,
                    date: Math.floor(Date.parse('2026-11-27T12:00:00Z') / 1000),
                    chat: groupFixture.groupOf(chatId),
                    from: { id: 4191, is_bot: false, first_name: 'Admin 4191', language_code: 'uk' },
                    text: 'Склади на сьогодні, 19.00:\n🔴Andriy, Bohdan, Vasyl, Lev\n🔵Dmytro, Ivan, Oleh, Petro'
                }
            });
            const admin = conversation(recorder, adminNumbered(4191));

            expect(admin.screen().text).toContain('Склад із «Games» не збережено');
            expect(admin.screen().text).toContain('У групу нічого не надіслано.');
            expect(sentTo(chatId)).toEqual([]);
        })
    );
});

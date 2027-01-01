import { layer, expect } from '@effect/vitest';
import { DbService, roleGrant } from '@rondo/db';
import { recordingTest, makeRecorder, refusal } from '@rondo/telegram/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { sql, eq } from 'drizzle-orm';
import * as Layer from 'effect/Layer';

import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { BotTestLayer } from '../@generic/layer/bot-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';

let modelCalls = 0;

const brokenModel = new MockLanguageModelV4({
    doGenerate: async () => {
        modelCalls += 1;

        return await Promise.reject(new Error('gateway down'));
    }
});

const testLayer = BotTestLayer(brokenModel).pipe(Layer.merge(testClock.FixedClockLayer));

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const pollsTo = (chatId: number) => recorder.calls.filter(call => call.method === 'sendPoll' && call.payload.chat_id === chatId);

    return { recorder, pollsTo };
});

layer(testLayer, { timeout: 60_000, excludeTestServices: true })('/newgame', it => {
    it.effect('posts the usual Friday game with two taps and shows its card', () =>
        record(function* ({ recorder, pollsTo }) {
            const { communityId, north } = yield* seasonFixture.seedSeason('ng-friday', { groupChatId: -1001, adminId: 101 });
            const owner = adminNumbered(101);
            const admin = conversation(recorder, owner);
            yield* admin.type('/newgame');
            const main = admin.screen();
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const [poll] = pollsTo(-1001);

            expect(main.text).toContain('⚽ Пʼятниця, 27 листопада, 19.00 North Arena');
            expect(main.text).toContain('1 поле, 22 місця');
            expect(main.text.split('\n').at(-1)).toBe('<b>Пт 27.11 · 19:00–20:30</b>');
            expect(main.buttons.map(row => row.map(button => button.text))).toEqual([
                ['✅ Надіслати в «Games»'],
                ['✓ 1 поле', '2 поля'],
                ['−1', 'Макс. 22', '+1'],
                ['−1', 'Мін. 10', '+1'],
                ['🕖 19:00', '📅 Пт 27.11'],
                ['📍 North Arena'],
                ['⚙️ 90 хв · матч 7′ · до 2 голів'],
                ['📝 Примітка', '📤 Куди'],
                ['↔️ Пн 30.11 18:30 · Park Field'],
                ['🛠 З нуля', '🏠 Меню']
            ]);
            expect(game).toMatchObject({ venueId: north, capacityMax: 22, fieldsPlanned: 1, status: 'open' });
            expect(poll?.payload.description).toBeUndefined();
            expect(admin.screen().id).toBe(main.id);
            expect(admin.screen().text).toContain('✅');
            expect(admin.screen().text).toContain('Пт 27.11 19:00 · North Arena');
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('swaps to the usual Monday, adds places, changes time and place, and keeps Back on every list', () =>
        record(function* ({ recorder }) {
            const { communityId, park } = yield* seasonFixture.seedSeason('ng-monday', { groupChatId: -1002, adminId: 102 });
            const owner = adminNumbered(102);
            const admin = conversation(recorder, owner);
            yield* admin.type('/newgame');
            yield* admin.tap('↔️ ');
            const monday = admin.screen();
            yield* admin.tap('+1');
            yield* admin.tap('+1');
            yield* admin.tap('🕖 18:30');
            const times = admin.labels();
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('🕖 18:30');
            yield* admin.tap('19:00');
            yield* admin.tap('📍 Park Field');
            const places = admin.labels();
            yield* admin.tap('North Arena');
            yield* admin.tap('📍 North Arena');
            yield* admin.tap('Park Field');
            yield* admin.tap('+1');
            const ready = admin.screen();
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-30');

            expect(monday.text).toContain('Понеділок, 30 листопада, 18.30 Park Field');
            expect(times.flat()).toEqual(expect.arrayContaining(['18:00', '✓ 18:30', '19:00', '⬅️ Назад']));
            expect(places).toEqual([['✓ Park Field'], ['North Arena'], ['➕ Нове місце'], ['📍 Адреса для «Park Field»'], ['⬅️ Назад']]);
            expect(ready.buttons[2]?.map(button => button.text)).toEqual(['−1', 'Макс. 21', '+1']);
            expect(game).toMatchObject({ venueId: park, capacityMax: 21 });
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('types another time, an unusual date and a new place with its pin, and refuses the past', () =>
        record(function* ({ recorder, pollsTo }) {
            const { communityId } = yield* seasonFixture.seedSeason('ng-typed', { groupChatId: -1003, adminId: 103 });
            const owner = adminNumbered(103);
            const admin = conversation(recorder, owner);
            yield* admin.type('/newgame');
            yield* admin.tap('🕖 19:00');
            yield* admin.type('20:15');
            yield* admin.tap('📅 Пт 27.11');
            yield* admin.type('20.11.2026');
            const refused = admin.screen().text;
            yield* admin.type('5.12');
            yield* admin.tap('📍 North Arena');
            yield* admin.tap('➕ Нове місце');
            yield* admin.type('River Court');
            const pinAsked = admin.screen();
            yield* admin.location(48.2, 16.4);
            const ready = admin.screen();
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-12-05');
            const [poll] = pollsTo(-1003);

            expect(refused).toContain('минул');
            expect(pinAsked.buttons.flat().map(button => button.text)).toContain('⏭ Пропустити');
            expect(ready.text).toContain('Субота, 5 грудня, 20.15 River Court');
            expect(game).toMatchObject({ capacityMax: 15, capacityMin: 10, fieldsPlanned: 1 });
            expect(poll?.payload.reply_markup).toEqual({
                inline_keyboard: [[{ text: '🗺 Маршрут', url: 'https://www.google.com/maps/search/?api=1&query=48.2,16.4' }]]
            });
        })
    );

    it.effect('keeps the previous draft after a conflicting time and saves a dotted German kick-off', () =>
        record(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('typed-de-uk', { groupChatId: -1083, adminId: 183 });
            const admin = conversation(recorder, 183);
            yield* admin.type('/newgame');
            yield* admin.type('Fr 19.30, 18 Plätze');
            expect(admin.labels().flat()).toContain('🕖 19:30');
            yield* admin.type('Mon 18:00 20:00');
            expect(admin.screen().text).toContain('час');
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            expect(game).toMatchObject({ startsAt: new Date('2026-11-27T18:30:00Z'), capacityMax: 18 });
        })
    );
    it.effect('walks the manual steps and creates a game without a poll', () =>
        record(function* ({ recorder, pollsTo }) {
            const { communityId } = yield* seasonFixture.seedSeason('ng-manual', { groupChatId: -1004, adminId: 104 });
            const owner = adminNumbered(104);
            const admin = conversation(recorder, owner);
            yield* admin.type('/newgame');
            yield* admin.tap('🛠 З нуля');
            yield* admin.tap('Сб 28.11');
            yield* admin.tap('➕ Нове місце');
            yield* admin.type('Hill Park');
            yield* admin.tap('⏭ Пропустити');
            yield* admin.type('17:00');
            yield* admin.tap('♾ Без ліміту');
            const preview = admin.screen();
            yield* admin.tap('💾 Зберегти без опитування');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-28');

            expect(preview.text).toContain('Субота, 28 листопада, 17.00 Hill Park');
            expect(game).toMatchObject({ capacityMax: null, status: 'open' });
            expect(pollsTo(-1004)).toHaveLength(0);
        })
    );

    it.effect('discards a draft with ✖️ and sends the poll to the admin when no group is linked', () =>
        record(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('ng-nogroup', { groupChatId: null, adminId: 105 });
            const owner = adminNumbered(105);
            const admin = conversation(recorder, owner);
            yield* admin.type('/newgame');
            yield* admin.tap('🏠 Меню');
            const home = admin.screen().text;
            yield* admin.type('/newgame');
            const main = admin.screen();
            yield* admin.tap('✅ Надіслати опитування мені');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(home).toContain('Rondo');
            expect(main.text).toContain('Опитування зʼявиться тут');
            expect(main.buttons[0]?.map(button => button.text)).toEqual(['✅ Надіслати опитування мені']);
            expect(main.text).not.toContain('📌 Закріплю');
            expect(main.text).toContain('Опитування зʼявиться тут, у групу перешлеш ти.');
            expect(main.buttons.flat().map(button => button.text)).not.toContain('📤 Куди');
            expect(game?.status).toBe('open');
        })
    );

    it.effect('passes times, dates and questions on the place screen to the assistant', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('ng-place', { groupChatId: -1059, adminId: 1059 });
            const admin = conversation(recorder, 1059);
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            for (const text of ['18:45', '5.12', 'Who is playing?', 'Хто грає', 'Політехнік', 'Quarry Court']) {
                yield* admin.type('/games');
                yield* admin.tap('📍 Місце');
                const before = modelCalls;
                yield* admin.type(text);
                expect(modelCalls).toBeGreaterThan(before);
            }
        })
    );

    it.effect('works while the AI gateway is down and hands other text to the assistant', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('ng-ai', { groupChatId: -1006, adminId: 106 });
            const owner = adminNumbered(106);
            const admin = conversation(recorder, owner);
            const before = modelCalls;
            yield* admin.type('/newgame');
            yield* admin.tap('🕖 19:00');
            yield* admin.type('/menu');
            yield* admin.type('20:15');
            const reply = admin.screen().text;

            expect(modelCalls).toBeGreaterThan(before);
            expect(reply).toBe('Не зрозумів текст, нічого не надіслано. Напиши, наприклад: пн 19:30 18, або збери кнопками.');
            expect(admin.labels()).toEqual([['➕ Нова гра', '📅 Ігри']]);
        })
    );

    it.effect('keeps two admins apart, consumes ✅ once and refuses an expired or revoked draft', () =>
        record(function* ({ recorder, pollsTo }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('ng-two', { groupChatId: -1007, adminId: 107 });
            const owner = adminNumbered(107);
            const second = adminNumbered(143, 'en');
            yield* seasonFixture.grantOrganizer(communityId, second.id);
            const first = conversation(recorder, owner);
            const other = conversation(recorder, second);
            yield* first.type('/newgame');
            yield* other.type('/newgame');
            yield* other.tap('↔️ ');
            yield* first.tap('+1');
            const ready = first.screen();
            yield* first.tapOn(ready, '✅ Надіслати');
            yield* first.tapOn(ready, '✅ Надіслати');
            yield* testClock.advanceNow(31 * 60_000);
            yield* other.tap('✅ Send');
            const expired = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;
            yield* other.type('/newgame');
            yield* db
                .update(roleGrant)
                .set({ valid: sql`tstzrange('2020-01-01', '2020-01-02')` })
                .where(eq(roleGrant.communityId, communityId));
            yield* other.tap('✅ Send');
            const friday = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const monday = yield* seasonFixture.gamesOn(communityId, '2026-11-30');

            expect(friday.map(game => game.capacityMax)).toEqual([23]);
            expect(pollsTo(-1007)).toHaveLength(1);
            expect(String(expired?.text)).toContain('out of date');
            expect(monday).toHaveLength(0);
            expect(other.screen().text).toContain('admin');
        })
    );

    it.effect('keeps the draft when Telegram refuses the poll and says what to do', () =>
        record(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('ng-refused', { groupChatId: -1008, adminId: 108 });
            const owner = adminNumbered(108);
            const admin = conversation(recorder, owner);
            yield* admin.type('/newgame');
            recorder.failures.set('sendPoll', refusal('sendPoll', 'Bad Request: not enough rights to send polls to the chat'));
            yield* admin.tap('✅ Надіслати');
            recorder.failures.delete('sendPoll');
            const refused = admin.screen();
            const none = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            yield* admin.tap('✅ Надіслати');
            const created = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(refused.text).toContain('Telegram');
            expect(none).toHaveLength(0);
            expect(created).toHaveLength(1);
        })
    );
});

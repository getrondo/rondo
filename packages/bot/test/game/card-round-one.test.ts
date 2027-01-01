import { layer, expect } from '@effect/vitest';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { walkManual } from '../@generic/util/walk-manual.util.ts';

const voteIn = (pollId: string, ids: readonly number[], optionIds: number[]) =>
    Effect.all(
        Array.from(ids, id =>
            deliver({
                poll_answer: {
                    poll_id: pollId,
                    user: { id, is_bot: false, first_name: `Player ${id}` },
                    option_ids: optionIds,
                    option_persistent_ids: []
                }
            })
        ),
        { concurrency: 1 }
    );

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const lastPoll = (chatId: number) => recorded.lastPollId(recorder, chatId);
    const sentTo = (chatId: number, method: string) =>
        recorder.calls.filter(call => call.method === method && call.payload.chat_id === chatId);

    return { recorder, lastPoll, sentTo };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('game card after the first design round', it => {
    it.effect('shows all players and where the poll is, and moves a game to another day', () =>
        record(function* ({ recorder, lastPoll }) {
            const { communityId } = yield* seasonFixture.seedSeason('r1-card', { groupChatId: -16_001, adminId: 1601 });
            const admin = conversation(recorder, adminNumbered(1601));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* voteIn(lastPoll(-16_001), [9601, 9602, 9603, 9604, 9605, 9606, 9607, 9608, 9609, 9610], [0]);
            const start = admin.taps();
            yield* admin.type('/games');
            const first = admin.screen();
            yield* admin.tap('📅 День');
            yield* admin.tap('Сб 28.11');
            const confirmation = admin.screen().text;
            yield* admin.tap('✅ Змінити й написати в «Games»');
            expect(admin.taps() - start).toBe(5);
            const [moved] = yield* seasonFixture.gamesOn(communityId, '2026-11-28');

            expect(first.buttons[0]?.map(button => button.text)).toEqual(['👕 Склади']);
            expect(first.text).toContain('📣 Опитування: «Games»');
            expect(first.text).toContain('Player 9608, Player 9609, Player 9610');
            expect(first.buttons.flat().some(button => button.text.includes('▶️'))).toBe(false);
            expect(confirmation.startsWith('Якщо повідомити, так буде в «Games»:')).toBe(true);
            expect(confirmation).toContain('В опитуванні лишаться старі дані.');
            expect(moved).toBeDefined();
        })
    );

    it.effect('keeps the notice in Ukrainian and gives its English reader the forwarding hint in English', () =>
        record(function* ({ recorder, sentTo }) {
            yield* seasonFixture.seedSeason('notice-reader', { groupChatId: null, adminId: 1608 });
            const admin = conversation(recorder, adminNumbered(1608));
            yield* admin.type('/newgame');
            yield* walkManual(admin, ['🛠 З нуля', 'Сб 28.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
            yield* admin.tap('👤 Надіслати опитування мені');
            yield* admin.tap('✅ Надіслати опитування мені');
            yield* admin.type('/language');
            yield* admin.tap('English');
            yield* admin.type('/games');
            yield* admin.tap('🕖 Time');
            yield* admin.tap('19:00');
            yield* admin.tap('✅ Change and send to me');
            const notice = sentTo(1608, 'sendMessage').findLast(call => String(call.payload.text).includes('📢'));

            expect(notice?.payload.text).toContain('📢 Зміни');
            expect(notice?.payload.text).toContain('↪️ Forward this to the group.');
        })
    );

    it.effect('keeps a game posted to me in my chat: poll, resend, teams and notices with a forward hint', () =>
        record(function* ({ recorder, sentTo, lastPoll }) {
            yield* seasonFixture.seedSeason('r1-mine', { groupChatId: null, adminId: 1602 });
            const admin = conversation(recorder, adminNumbered(1602));
            yield* admin.type('/newgame');
            yield* walkManual(admin, ['🛠 З нуля', 'Сб 28.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
            const saved = admin.screen();
            yield* admin.tap('👤 Надіслати опитування мені');
            const ask = admin.screen().text;
            yield* admin.tap('✅ Надіслати опитування мені');
            const receipt = admin.screen();
            yield* admin.tap('✏️ Змінити');
            const mine = admin.screen();
            yield* admin.tap('✅ Надіслати опитування ще раз');
            const resent = sentTo(1602, 'forwardMessage');
            yield* voteIn(lastPoll(1602), [9701, 9702, 9703, 9704], [0]);
            yield* admin.type('/games');
            yield* admin.tap('👕 Склади');
            const teamsAsk = admin.screen();
            yield* admin.tap('✅ Надіслати мені');
            const lineup = sentTo(1602, 'sendMessage').findLast(call => String(call.payload.text).startsWith('<b>Склади'));
            const hint = admin.screen();
            yield* admin.tap('⬅️ До гри');
            yield* admin.tap('🕖 Час');
            yield* admin.tap('19:00');
            const changeAsk = admin.screen();
            yield* admin.tap('✅ Змінити й надіслати мені');
            const notice = sentTo(1602, 'sendMessage').findLast(call => String(call.payload.text).includes('📢'));

            expect(saved.text).toContain('📭 Опитування ще немає');
            expect(ask.startsWith('Надішлю тобі, а ти перешлеш у групу:')).toBe(true);
            expect(receipt.text).toBe('✅ Опитування в тебе.\nНатисни й утримуй опитування → Переслати → група.');
            expect(mine.text).toContain('👤 Опитування в тебе, переслати треба самому');
            expect(resent).toHaveLength(1);
            expect(teamsAsk.text).not.toContain('🔄');
            expect(teamsAsk.text.split('\n')).toContain('Поки нічого не надіслано.');
            expect(String(lineup?.payload.text)).not.toContain('Перешли');
            expect(hint.text).toContain('👇 Склади нижче: натисни й утримуй → Переслати → група.');
            expect(recorded.labelsOf(changeAsk)).toEqual(
                expect.arrayContaining(['✅ Змінити й надіслати мені', 'Змінити без повідомлення'])
            );
            expect(String(notice?.payload.text)).toContain('↪️ Перешли це в групу.');
        })
    );

    it.effect('sends automatic messages of a game posted to me only to me, even with a linked group', () =>
        record(function* ({ recorder, lastPoll, sentTo }) {
            yield* seasonFixture.seedSeason('r1-private', { groupChatId: -16_003, adminId: 1603 });
            const admin = conversation(recorder, adminNumbered(1603));
            yield* admin.type('/newgame');
            yield* admin.tap('Макс. 22');
            yield* admin.type('1');
            yield* admin.tap('📤 Куди');
            yield* admin.tap('👤 Тільки мені');
            yield* admin.tap('✅ Надіслати опитування мені');
            const pollId = lastPoll(1603);
            yield* voteIn(pollId, [9801, 9802], [0]);
            yield* voteIn(pollId, [9801], []);
            const promoted = sentTo(1603, 'sendMessage').findLast(call => String(call.payload.text).includes('Player 9802'));

            expect(promoted).toBeDefined();
            expect(recorder.calls.filter(call => call.payload.chat_id === -16_003)).toHaveLength(0);
        })
    );

    it.effect('asks before a permanent delete, says the poll closes on cancel and shows the limit change', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r1-ask', { groupChatId: -16_004, adminId: 1604 });
            const admin = conversation(recorder, adminNumbered(1604));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* admin.tap('🗑 Видалити');
            const remove = admin.screen();
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('✖️ Скасувати гру');
            yield* admin.tap('Погода');
            const cancel = admin.screen().text;
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('20');
            const limit = admin.screen().text;

            expect(remove.text).toBe(
                '🗑 Видалити гру: Пт 27.11 19:00 · North Arena?\nБот нікому не напише. Повернути гру не можна.\nОпитування закриється в будь-якому разі, і в пересланих копіях теж.\nЗакриється в «Games».\nСамі копії можуть лишитися видимими.'
            );
            expect(recorded.labelsOf(remove)).not.toContain('🏠 Меню');
            expect(recorded.labelsOf(remove)).toContain('🗑 Видалити назавжди');
            expect(cancel).toContain('Опитування закриється в будь-якому разі, і в пересланих копіях теж.');
            expect(limit).toMatch(/<blockquote>[\s\S]*👥 Місць: 22 → 20[\s\S]*<\/blockquote>/u);
            expect(limit).toContain(
                'Опитування в чаті не зміниться, там залишиться старе число місць. Список під опитуванням оновиться сам.'
            );
        })
    );
});

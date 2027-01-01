import { layer, expect } from '@effect/vitest';
import { DbService, venue } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const postsIn = (chatId: number) => recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === chatId);

    return { recorder, postsIn };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('game card after the second design round', it => {
    it.effect('puts the new limit inside the group notice and says that the list follows', () =>
        record(function* ({ recorder, postsIn }) {
            const { communityId } = yield* seasonFixture.seedSeason('r2-limit', { groupChatId: -18_001, adminId: 1801 });
            const admin = conversation(recorder, adminNumbered(1801));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const card = admin.screen();
            yield* admin.tap('👥 Ліміт');
            const sizes = admin.labels();
            yield* admin.type('20');
            const ask = admin.screen();
            yield* admin.tap('✅ Змінити й написати в «Games»');
            const notice = String(postsIn(-18_001).at(-1)?.payload.text);
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(card.text).toContain('Поки ніхто не записався · 22 місця · мінімум 10');
            expect(card.text).not.toContain('📣 Опитування:');
            expect(sizes[0]).toEqual(['−1', 'Макс. 22', '+1']);
            expect(ask.text).toMatch(/<blockquote>[\s\S]*👥 Місць: 22 → 20[\s\S]*<\/blockquote>/u);
            expect(ask.text.split('\n').at(-1)).toBe(
                'Опитування в чаті не зміниться, там залишиться старе число місць. Список під опитуванням оновиться сам.'
            );
            expect(recorded.labelsOf(ask)).toEqual(['✅ Змінити й написати в «Games»', 'Змінити без повідомлення', '⬅️ Назад']);
            expect(notice).toContain('👥 Місць: 22 → 20');
            expect(notice).not.toContain('<s>');
            expect(game).toMatchObject({ capacityMax: 20 });
        })
    );

    it.effect('speaks of my chat, not a group, for a game kept with me, in Russian', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r2-mine', { groupChatId: null, adminId: 1802 });
            const admin = conversation(recorder, adminNumbered(1802, 'ru'));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Отправить опрос мне');
            yield* admin.tap('✏️ Изменить');
            yield* admin.tap('🕖 Время');
            yield* admin.tap('19:30');
            const change = admin.screen();
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('✖️ Отменить игру');
            yield* admin.tap('Погода');
            const cancel = admin.screen();

            expect(change.text.split('\n')[0]).toBe('Пришлю тебе, а ты перешлёшь в группу:');
            expect(change.text).toContain('Опрос в чате не изменится, там останется старое время.');
            expect(change.text).not.toContain('Игроки узнают');
            expect(recorded.labelsOf(change)).toEqual(['✅ Изменить и прислать мне', 'Изменить без сообщения', '⬅️ Назад']);
            expect(recorded.labelsOf(cancel)).toEqual(['✅ Отменить и прислать мне', 'Отменить игру без сообщения', '⬅️ Назад']);
        })
    );

    it.effect('accepts a typed date, time and limit on the card with the same warnings and offers every place with a new one', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r2-typed-card', { groupChatId: -18_003, adminId: 1803 });
            const admin = conversation(recorder, adminNumbered(1803));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* admin.tap('📅 День');
            const days = admin.labels().flat();
            yield* admin.type('20.11.2026');
            const past = admin.screen().text;
            yield* admin.type('5.12');
            const moved = admin.screen().text;
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('🕖 Час');
            yield* admin.type('25:00');
            const badTime = admin.screen().text;
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('120');
            const badLimit = admin.screen().text;
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('📍 Місце');
            const places = admin.labels();
            yield* admin.tap('➕ Нове місце');
            yield* admin.type('Quarry Court');
            yield* admin.tap('Змінити без повідомлення');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const [quarry] = yield* db.select({ id: venue.id }).from(venue).where(eq(venue.name, 'Quarry Court'));

            expect(days.slice(-3)).toEqual(['Сьогодні 26.11', '⬅️ Назад', '🏠 Меню']);
            expect(past.split('\n').at(-1)).toBe('⚠️ Ця дата вже минула. Обери день нижче або напиши, напр. 5.12.');
            expect(moved).toContain('📅 День: Пт 27.11 → Сб 05.12');
            expect(badTime.split('\n').at(-1)).toBe('⚠️ Не зрозумів час. Напиши, напр. 18:45.');
            expect(badLimit.split('\n').at(-1)).toBe('⚠️ Напиши число від 1 до 99.');
            expect(places).toEqual([['Park Field'], ['➕ Нове місце'], ['⬅️ Назад', '🏠 Меню']]);
            expect(game?.venueId).toBe(quarry?.id);
        })
    );

    it.effect('lays the card out in a grid with teams alone, cancel and delete on their own rows and capitalised reasons', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r2-grid', { groupChatId: -18_004, adminId: 1804 });
            const admin = conversation(recorder, adminNumbered(1804));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const created = admin.screen();
            yield* admin.tap('✖️ Скасувати гру');
            const reasons = admin.labels();

            expect(recorded.labelsOf(created)).toEqual([
                '🕖 Час',
                '📅 День',
                '📍 Місце',
                '👥 Ліміт',
                '✓ 1 поле',
                '2 поля',
                '⚙️ 90 хв · матч 7′ · до 2 голів',
                '✖️ Скасувати гру',
                '🗑 Видалити гру',
                '⬅️ Назад',
                '🏠 Меню'
            ]);
            expect(created.buttons.map(row => row.length)).toEqual([2, 2, 2, 1, 1, 1, 2]);
            expect(reasons.flat().slice(0, 2)).toEqual(['Погода', 'Мало гравців']);
        })
    );
});

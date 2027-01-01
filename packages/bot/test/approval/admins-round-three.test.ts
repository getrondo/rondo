import { layer, expect } from '@effect/vitest';
import { recordTelegram } from '@rondo/telegram/testing';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { walkManual } from '../@generic/util/walk-manual.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('two admins after the council', it => {
    it.effect('shows the game the other admin already posted instead of creating a second one', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('r3-two-admins', { groupChatId: -23_001, adminId: 2301 });
            yield* seasonFixture.grantOrganizer(communityId, 2302);
            const first = conversation(recorder, adminNumbered(2301));
            const second = conversation(recorder, adminNumbered(2302, 'ru'));
            yield* first.type('/newgame');
            yield* second.type('/newgame');
            yield* first.tap('✅ Надіслати');
            yield* second.tap('✅ Отправить');
            const shown = second.screen();
            const games = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(games).toHaveLength(1);
            expect(recorded.pollsTo(recorder, -23_001)).toHaveLength(1);
            expect(shown.text.split('\n')[0]).toBe('Игра уже есть, второй опрос не отправлен.');
            expect(shown.text).toContain('📣 Опрос: «Games»');
        })
    );

    it.effect('checks the kickoff again at ✅ and refuses a time the clock change skips', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('r3-kickoff', { groupChatId: -27_001, adminId: 2701 });
            const admin = conversation(recorder, adminNumbered(2701));
            yield* admin.type('/newgame');
            yield* admin.type('26.11 10:15');
            yield* testClock.advanceNow(20 * 60_000);
            yield* admin.tap('✅ Надіслати');
            const late = admin.screen();
            yield* admin.type('/newgame');
            yield* admin.type('28.3.2027 2:30');
            yield* admin.tap('✅ Надіслати');
            const skipped = admin.screen();
            const today = yield* seasonFixture.gamesOn(communityId, '2026-11-26');
            const spring = yield* seasonFixture.gamesOn(communityId, '2027-03-28');

            expect(late.text.split('\n').at(-1)).toBe('⚠️ Час гри вже минув, нічого не надіслано. Обери інший час або день.');
            expect(skipped.text.split('\n').at(-1)).toBe('⚠️ Такого часу цього дня немає: годинник переводять. Обери інший час.');
            expect(today).toEqual([]);
            expect(spring).toEqual([]);
            expect(recorded.pollsTo(recorder, -27_001)).toEqual([]);
        })
    );

    it.effect('checks the stored kickoff again before posting the poll of an existing game', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r4-announce-kickoff', { groupChatId: -27_011, adminId: 2711 });
            const admin = conversation(recorder, adminNumbered(2711));
            yield* admin.type('/newgame');
            yield* walkManual(admin, ['🛠 З нуля', 'Сьогодні 26.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
            yield* testClock.setNow(Date.parse('2026-11-26T17:20:00Z'));
            yield* admin.type('/games');
            yield* admin.tap('Чт 26.11 18:30');
            yield* admin.tap('📣 Надіслати в «Games»');
            yield* testClock.advanceNow(15 * 60_000);
            yield* admin.tap('✅ Надіслати в «Games»');

            expect(recorded.pollsTo(recorder, -27_011)).toEqual([]);
            expect(admin.screen().text.split('\n')[0]).toBe('⚠️ Час гри вже минув, нічого не надіслано. Обери інший час або день.');
        })
    );
});

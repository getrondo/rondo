import { layer, expect } from '@effect/vitest';
import { DbService, community } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { sql, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { walkManual } from '../@generic/util/walk-manual.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('failures outside a confirmation', it => {
    it.effect('answers a card post with a broken template with the reason, a toast and navigation, never a failed update', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r5-template', { groupChatId: -33_001, adminId: 3301 });
            const admin = conversation(recorder, adminNumbered(3301));
            yield* admin.type('/newgame');
            yield* walkManual(admin, ['🛠 З нуля', 'Сб 28.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
            yield* db
                .update(community)
                .set({ settings: sql`${community.settings} || ${JSON.stringify({ poll: { question: 7 } })}::jsonb` })
                .where(eq(community.id, communityId));
            const tapped = yield* admin.tap('📣 Надіслати в «Games»').pipe(Effect.exit);
            const screen = admin.screen();
            const toast = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text;
            const reason = 'Шаблон опитування в налаштуваннях спільноти зламаний, нічого не надіслано.';

            expect(tapped._tag).toBe('Success');
            expect(screen.text).toBe(`⚠️ ${reason}`);
            expect(recorded.labelsOf(screen)).toEqual(['📅 Ігри', '🏠 Меню']);
            expect(toast).toBe(`⚠️ ${reason}`);
            expect(recorded.pollsTo(recorder, -33_001)).toEqual([]);
        })
    );
});

import { layer, expect } from '@effect/vitest';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';

import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';

const broken = ['editMessageText', 'sendMessage'];

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('receipts after the council', it => {
    it.effect('never says nothing was sent when the screen after a sent poll could not be shown', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('r3-receipt', { groupChatId: null, adminId: 2801 });
            const admin = conversation(recorder, adminNumbered(2801));
            yield* admin.type('/newgame');
            const preview = admin.screen();
            for (const method of broken) {
                recorder.failures.set(method, refusal(method, 'Bad Request: message to edit not found'));
            }
            yield* admin.tapOn(preview, '✅ Надіслати опитування мені').pipe(Effect.exit);
            for (const method of broken) {
                recorder.failures.delete(method);
            }
            yield* admin.tapOn(preview, '✅ Надіслати опитування мені');
            const after = admin.screen();
            const games = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(games).toHaveLength(1);
            expect(after.text).not.toContain('нічого не надіслано');
            expect(after.text.split('\n')[0]).toBe('✅ Гру вже створено. Другого опитування немає.');
        })
    );
});

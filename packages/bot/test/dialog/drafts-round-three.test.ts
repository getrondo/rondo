import { layer, expect } from '@effect/vitest';
import { recordTelegram } from '@rondo/telegram/testing';

import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('drafts after the council', it => {
    it.effect('keeps a live draft when a menu button on an older message is tapped', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r3-old-menu', { groupChatId: -20_001, adminId: 2001 });
            const admin = conversation(recorder, adminNumbered(2001));
            yield* admin.type('/start');
            const start = admin.screen();
            yield* admin.type('/newgame');
            const draft = admin.screen();
            yield* admin.tapOn(start, '📅 Ігри');
            yield* admin.tapOn(draft, '+1');
            const stepped = recorder.calls.findLast(call => call.method === 'editMessageText' && call.payload.message_id === draft.id);

            expect(String(stepped?.payload.text)).toContain('Опитування буде таким:');
            expect(JSON.stringify(stepped?.payload.reply_markup)).toContain('Макс. 23');
        })
    );
});

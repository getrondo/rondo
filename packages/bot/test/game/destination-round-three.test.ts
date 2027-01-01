import { layer, expect } from '@effect/vitest';
import { DbService, telegramChat } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';

import { toShortId } from '../../src/@generic/util/to-short-id.util.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('destinations after the council', it => {
    it.effect('sends nothing when the previewed group moved to another topic and shows a fresh preview', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r3-topic', { groupChatId: -21_101, adminId: 2111 });
            const admin = conversation(recorder, adminNumbered(2111));
            yield* admin.type('/newgame');
            yield* db.update(telegramChat).set({ topicId: 77 }).where(eq(telegramChat.chatId, -21_101n));
            yield* admin.tap('✅ Надіслати');
            const refused = admin.screen();
            yield* admin.tap('✅ Надіслати');
            const games = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(refused.text.split('\n').at(-1)).toBe('⚠️ Дані змінилися, нічого не надіслано. Переглянь ще раз і натисни ✅.');
            expect(recorded.pollsTo(recorder, -21_101)).toHaveLength(1);
            expect(recorded.pollsTo(recorder, -21_101)[0]?.payload.message_thread_id).toBe(77);
            expect(games).toHaveLength(1);
        })
    );

    it.effect('says a place of another community is gone and offers no ✅ on the preview or the card', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r3-own-place', { groupChatId: -21_102, adminId: 2112 });
            const { park: foreign } = yield* seasonFixture.seedSeason('r3-foreign-place', { groupChatId: -21_103, adminId: 2113 });
            const admin = conversation(recorder, adminNumbered(2112));
            yield* admin.type('/newgame');
            const [revision] = /^n:(\d+):/u.exec(admin.screen().buttons[0]?.[0]?.callback_data ?? '')?.slice(1) ?? [];
            yield* admin.press(`n:${revision}:vs:${toShortId(foreign)}`);
            const preview = admin.screen();
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* admin.press(
                `c:vs:${
                    /^m:g:(.+)$/u.exec(
                        admin
                            .screen()
                            .buttons.flat()
                            .find(button => button.callback_data?.startsWith('c:t:'))
                            ?.callback_data?.replace(/^c:t:/u, 'm:g:') ?? ''
                    )?.[1] ?? ''
                }:${toShortId(foreign)}`
            );
            const card = admin.screen();

            expect(preview.text.split('\n').at(-1)).toBe('⚠️ Цього місця вже немає.');
            expect(preview.buttons.flat().some(button => button.text.startsWith('✅'))).toBe(false);
            expect(card.text).not.toContain('Park Field');
            expect(card.buttons.flat().some(button => button.text.startsWith('✅'))).toBe(false);
        })
    );
});

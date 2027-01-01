import { layer, expect } from '@effect/vitest';
import { ChatPurposeEnum } from '@rondo/contracts';
import { linkGroup } from '@rondo/core/testing';
import { DbService, session } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { unknownCardPoll } from '../@generic/util/unknown-card-poll.util.ts';
import { walkManual } from '../@generic/util/walk-manual.util.ts';

const changed = '⚠️ Дані змінилися, нічого не надіслано. Переглянь ще раз і натисни ✅.';

const saveManual = ['🛠 З нуля', 'Сб 28.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування'];

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('previewed chats and topics', it => {
    it.effect('posts a card poll only to the previewed chat and topic and shows a fresh preview after a move', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('r4-card-topic', { groupChatId: -28_001, adminId: 2801 });
            const admin = conversation(recorder, adminNumbered(2801));
            yield* admin.type('/newgame');
            yield* walkManual(admin, saveManual);
            yield* admin.tap('📣 Надіслати в «Games»');
            yield* linkGroup(communityId, { chatId: -28_001, title: 'Games', topicId: 9 });
            yield* admin.tap('✅ Надіслати в «Games»');
            const fresh = admin.screen();
            const before = recorded.pollsTo(recorder, -28_001).length;
            yield* admin.tap('✅ Надіслати в «Games»');

            expect(before).toBe(0);
            expect(fresh.text.split('\n')[0]).toBe(changed);
            expect(recorded.pollsTo(recorder, -28_001).map(call => call.payload.message_thread_id)).toEqual([9]);
        })
    );

    it.effect('forwards from the card and after /newgame only to the previewed topic of the other group', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId, north } = yield* seasonFixture.seedSeason('r4-forward-topic', { groupChatId: -28_011, adminId: 2802 });
            yield* seasonFixture.seedSecondGroup(communityId, { main: -28_011, second: -28_012, venueId: north });
            const admin = conversation(recorder, adminNumbered(2802));
            yield* admin.type('/newgame');
            yield* admin.tap('📤 Куди');
            yield* admin.tap('«Games» і «Second»');
            yield* linkGroup(communityId, { chatId: -28_012, title: 'Second', topicId: 6, purpose: ChatPurposeEnum.OTHER });
            yield* admin.tap('✅ Надіслати в обидві групи');
            const result = admin.screen().text;
            const afterNewGame = recorded.forwardsTo(recorder, -28_012).length;
            yield* admin.tap('📣 Надіслати ще в «Second»');
            yield* linkGroup(communityId, { chatId: -28_012, title: 'Second', topicId: 7, purpose: ChatPurposeEnum.OTHER });
            yield* admin.tap('✅ Надіслати в «Second»');
            const fresh = admin.screen();
            const afterCard = recorded.forwardsTo(recorder, -28_012).length;
            yield* admin.tap('✅ Надіслати в «Second»');

            expect(afterNewGame).toBe(0);
            expect(result).toContain('«Second»');
            expect(afterCard).toBe(0);
            expect(fresh.text.split('\n')[0]).toBe(changed);
            expect(recorded.forwardsTo(recorder, -28_012).map(call => call.payload.message_thread_id)).toEqual([7]);
        })
    );

    it.effect('posts the card poll only as it was previewed and shows a fresh preview when the game changed', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r5-card-summary', { groupChatId: -28_031, adminId: 2804 });
            const admin = conversation(recorder, adminNumbered(2804));
            yield* admin.type('/newgame');
            yield* walkManual(admin, saveManual);
            yield* admin.tap('📣 Надіслати в «Games»');
            yield* db.update(session).set({ capacityMax: 30 }).where(eq(session.communityId, communityId));
            yield* admin.tap('✅ Надіслати в «Games»');
            const fresh = admin.screen();

            expect(recorded.pollsTo(recorder, -28_031)).toEqual([]);
            expect(fresh.text.split('\n')[0]).toBe(changed);
            expect(fresh.text).toContain('30');
        })
    );

    it.effect('retries an unknown card poll only to the chat and topic of the first attempt', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('r5-retry-topic', { groupChatId: -28_041, adminId: 2805 });
            const admin = conversation(recorder, adminNumbered(2805));
            yield* admin.type('/newgame');
            yield* unknownCardPoll(recorder, admin);
            yield* linkGroup(communityId, { chatId: -28_041, title: 'Games', topicId: 8 });
            yield* admin.tap('📣 Немає, надіслати в «Games»');
            yield* admin.tap('✅ Надіслати в «Games»');
            const fresh = admin.screen();
            const afterFirst = recorded.pollsTo(recorder, -28_041).length;
            yield* admin.tap('✅ Надіслати в «Games»');

            expect(afterFirst).toBe(1);
            expect(fresh.text.split('\n')[0]).toBe(changed);
            expect(recorded.pollsTo(recorder, -28_041).map(call => call.payload.message_thread_id)).toEqual([undefined, 8]);
        })
    );
});

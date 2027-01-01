import { layer, expect } from '@effect/vitest';
import { PlayerListService } from '@rondo/core';
import { DbService, gamePost, session } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';

import { RecordPostService } from '../../src/record/service/record-post.service.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { listGame } from '../@generic/util/list-game.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('list recovery after a claim', it => {
    it.effect('waits out a crashed deletion lease then clears it on a fresh claim', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const jobs = yield* RecordPostService;
            recorder.failures.set('sendRichMessage', refusal('sendRichMessage', 'Bad Request'));
            const { group, sessionId } = yield* listGame(recorder, 7721, 10);
            recorder.failures.delete('sendRichMessage');
            yield* db
                .update(gamePost)
                .set({ editingAt: new Date(testClock.thursdayMorning) })
                .where(eq(gamePost.sessionId, sessionId));
            yield* jobs.repairPosts(new Date(testClock.thursdayMorning));
            expect(group.posts()).toBe(0);
            yield* testClock.advanceNow(66_000);
            yield* jobs.repairPosts(new Date(testClock.thursdayMorning + 66_000));
            expect(group.posts()).toBe(1);
            expect(yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId))).toMatchObject([{ editingAt: null }]);
        })
    );

    it.effect('publishes over an empty placeholder exactly once', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const lists = yield* PlayerListService;
            recorder.failures.set('sendRichMessage', refusal('sendRichMessage', 'Bad Request'));
            const { group, sessionId, chatId } = yield* listGame(recorder, 7722, 10);
            recorder.failures.delete('sendRichMessage');
            yield* db.update(gamePost).set({ status: null }).where(eq(gamePost.sessionId, sessionId));
            const publish = lists.publishPost({
                sessionId,
                target: { chatId: BigInt(chatId), topicId: null },
                approval: { _tag: 'approver', tgUserId: 7722n },
                now: new Date(testClock.thursdayMorning)
            });
            yield* publish;
            yield* publish;
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('deletes while a refused first list is rate limited', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            recorder.failures.set(
                'sendRichMessage',
                refusal('sendRichMessage', 'Too Many Requests', { error_code: 429, parameters: { retry_after: 120 } })
            );
            const { admin, sessionId } = yield* listGame(recorder, 7723, 10);
            yield* admin.tap('🗑 Видалити гру');
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* db.select().from(session).where(eq(session.id, sessionId))).toHaveLength(0);
        })
    );
});

import { layer, expect } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { PostDeliveryService, SeatService } from '@rondo/core';
import { raceDatabaseUrl } from '@rondo/core/testing';
import { GamePostKindEnum } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';
import * as Random from 'effect/Random';

import { RecordPostService } from '../../src/record/service/record-post.service.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { RaceMenuLayer } from '../@generic/layer/race-menu.layer.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { startUpdatesAt } from '../@generic/util/start-updates-at.util.ts';

const withoutPostgres = isEmptyString(raceDatabaseUrl);

layer(RaceMenuLayer, { timeout: 120_000, excludeTestServices: true })('player list on Postgres', it => {
    it.effect.skipIf(withoutPostgres)('claims one refused list when a vote and a job race after retry_after', () =>
        recordTelegram(function* ({ recorder }) {
            const { repairPosts } = yield* RecordPostService;
            recorder.failures.set(
                'sendRichMessage',
                refusal('sendRichMessage', 'Too Many Requests', {
                    error_code: 429,
                    parameters: { retry_after: 120 }
                })
            );
            const adminId = yield* Random.nextIntBetween(3_000_000, 3_900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { vote, group, chatId } = yield* listGame(recorder, adminId, 10);
            recorder.failures.delete('sendRichMessage');
            yield* vote(1, 'Early');
            expect(group.posts()).toBe(0);
            yield* testClock.advanceNow(120_000);
            yield* Effect.all([vote(2, 'Now'), repairPosts(new Date(testClock.thursdayMorning + 123_000))], { concurrency: 2 });
            expect(group.posts()).toBe(1);
            expect(group.post().text).toContain('Now');
            expect(recorder.calls.filter(call => call.method === 'sendRichMessage' && call.payload.chat_id === chatId)).toHaveLength(2);
        })
    );

    it.effect.skipIf(withoutPostgres)('gives concurrent voters one last seat and shows the other in the same list', () =>
        recordTelegram(function* ({ recorder }) {
            const postDeliveryService = yield* PostDeliveryService;
            const seatService = yield* SeatService;

            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { vote, group, sessionId, refs, chatId } = yield* listGame(recorder, adminId, 2);
            yield* vote(0, 'First');
            yield* Effect.all([vote(1, 'North', { optionIds: [0], elapsed: 0 }), vote(2, 'South', { optionIds: [0], elapsed: 0 })], {
                concurrency: 2
            });
            const rows = yield* seatService.roster(sessionId);
            const seated = rows.find(row => Object.is(row.status, 'in') && row.displayName !== 'First');
            const waiting = rows.find(row => Object.is(row.status, 'waitlisted'));
            const row = yield* postDeliveryService.rowOf(sessionId, GamePostKindEnum.LIST);
            const edits = recorder.calls.filter(call => call.payload.chat_id === chatId && call.method === 'editMessageText');

            expect(rows.map(entry => entry.status).toSorted()).toEqual(['in', 'in', 'waitlisted']);
            expect(group.posts()).toBe(1);
            expect(group.post().text).toContain(`<p>First, ${seated?.displayName}</p><p>⏳ Черга: ${waiting?.displayName}</p>`);
            expect(row?.shown).toBeTruthy();
            expect(row?.editingAt).toBeNull();
            expect(edits).toHaveLength(2);
            const card = refs.find(ref => Object.is(ref.purpose, 'game_card'));
            expect(card?.messageId).toEqual(expect.any(Number));
            expect(edits.every(call => call.payload.message_id === card?.messageId)).toBe(true);
        })
    );
});

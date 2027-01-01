import { layer, expect } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { raceDatabaseUrl } from '@rondo/core/testing';
import { DbService, processedUpdate } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Random from 'effect/Random';

import { recordCallback } from '../../src/@generic/util/record-callback.util.ts';
import { RaceMenuLayer } from '../@generic/layer/race-menu.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { matchNight } from '../@generic/util/match-night.util.ts';

const withoutPostgres = isEmptyString(raceDatabaseUrl);

layer(RaceMenuLayer, { timeout: 60_000, excludeTestServices: true })('button updates on Postgres', it => {
    it.effect.skipIf(withoutPostgres)('settles blocked record and group switch taps once with the local retry advice', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const adminId = yield* Random.nextIntBetween(4_000_000, 4_900_000);
            const groupChatId = -adminId;
            const { communityId, sessionId } = yield* matchNight(`busy-tap-${adminId}`, { adminId, groupChatId, teams: 2 });
            const locked = yield* Deferred.make<boolean>();
            const release = yield* Deferred.make<boolean>();
            const holder = yield* db
                .withCommunityLock({ id: communityId }, Deferred.succeed(locked, true).pipe(Effect.andThen(Deferred.await(release))))
                .pipe(Effect.forkChild);
            yield* Deferred.await(locked);
            const taps = [
                { data: `g:p:0:${groupChatId}`, from: adminNumbered(adminId), chat: { id: adminId, type: 'private', first_name: 'Admin' } },
                {
                    data: recordCallback.build(sessionId, 'n', 3),
                    from: adminNumbered(adminId * 100, 'en'),
                    chat: { id: groupChatId, type: 'supergroup', title: 'Games' }
                }
            ] as const;
            for (const [index, { data, from, chat }] of taps.entries()) {
                const updateId = adminId * 1000 + 500 + index;
                const tap = deliver({
                    update_id: updateId,
                    callback_query: { id: String(updateId), data, from, chat_instance: 'game', message: { chat, message_id: 7, date: 0 } }
                });
                yield* tap;
                yield* tap;
                const [row] = yield* db.select().from(processedUpdate).where(eq(processedUpdate.updateId, updateId));
                expect(row?.doneAt).toBeInstanceOf(Date);
            }
            yield* Deferred.succeed(release, true);
            yield* Fiber.join(holder);
            expect(recorder.calls.filter(call => call.method === 'answerCallbackQuery').map(call => call.payload.text)).toEqual([
                'Зараз триває інша зміна. Спробуй за кілька секунд.',
                'Another change is in progress. Try again in a few seconds.'
            ]);
        })
    );
});

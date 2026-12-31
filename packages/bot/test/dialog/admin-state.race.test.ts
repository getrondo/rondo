import { expect, layer } from '@effect/vitest';
import { isDefined, isEmptyString } from '@rnw-community/shared';
import { AwaitingEnum } from '@rondo/contracts';
import { LocalPostgresLayer, raceDatabaseUrl, seedCommunity, seedConfig } from '@rondo/core/testing';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Random from 'effect/Random';

import { DialogService } from '../../src/dialog/service/dialog.service.ts';

const now = new Date('2026-11-25T08:00:00Z');
const racers = 8;
const withoutPostgres = isEmptyString(raceDatabaseUrl);
const postgresLayer = LocalPostgresLayer(raceDatabaseUrl);
layer(DialogService.layer.pipe(Layer.provideMerge(postgresLayer)), { timeout: 120_000, excludeTestServices: true })(
    'admin state races on a real Postgres',
    it => {
        it.effect.skipIf(withoutPostgres)('hands typed input and a confirmation to exactly one of many racers', () =>
            Effect.gen(function* () {
                const dialogService = yield* DialogService;

                const tgUserId = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000).pipe(Effect.map(BigInt));
                const { communityId } = yield* seedCommunity(seedConfig(`race-state-${tgUserId}`));
                const saved = yield* dialogService.save({
                    tgUserId,
                    communityId,
                    messageId: 1,
                    awaiting: AwaitingEnum.GROUP_TOPIC,
                    draft: { chatId: 1 },
                    now
                });
                const typed = yield* Effect.all(
                    Array.from({ length: racers }, () => dialogService.takeAwaiting(tgUserId, saved.revision, now)),
                    { concurrency: 'unbounded' }
                );
                const live = yield* dialogService.save({ tgUserId, communityId, messageId: 1, awaiting: null, draft: { chatId: 1 }, now });
                const confirmed = yield* Effect.all(
                    Array.from({ length: racers }, () => dialogService.consume(tgUserId, live.revision, now)),
                    { concurrency: 'unbounded' }
                );

                expect(typed.filter(entry => Option.isSome(entry))).toHaveLength(1);
                expect(confirmed.filter(entry => Option.isSome(entry))).toHaveLength(1);
            })
        );

        it.effect.skipIf(withoutPostgres)('lands one of many writes over the same loaded draft and never hands a revision out twice', () =>
            Effect.gen(function* () {
                const dialogService = yield* DialogService;

                const tgUserId = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000).pipe(Effect.map(BigInt));
                const { communityId } = yield* seedCommunity(seedConfig(`race-draft-${tgUserId}`));
                const state = { tgUserId, communityId, messageId: 1, awaiting: null, now };
                const loaded = yield* dialogService.save({ ...state, draft: { chatId: 0 } });
                const writes = yield* Effect.all(
                    Array.from({ length: racers }, (_, index) =>
                        dialogService.replace({ ...state, draft: { chatId: index + 1 } }, loaded.revision)
                    ),
                    { concurrency: 'unbounded' }
                );
                const churn = yield* Effect.all(
                    Array.from({ length: racers }, (_, index) =>
                        index % 2 === 0
                            ? dialogService.save({ ...state, draft: { chatId: index } })
                            : dialogService.clear(tgUserId).pipe(Effect.as(null))
                    ),
                    { concurrency: 'unbounded' }
                );
                const revisions = churn.filter(row => isDefined(row)).map(row => row.revision);

                expect(writes.filter(entry => Option.isSome(entry))).toHaveLength(1);
                expect(new Set(revisions).size).toBe(revisions.length);
                expect(revisions.every(revision => revision > loaded.revision)).toBe(true);
            })
        );
    }
);

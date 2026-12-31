import { expect, layer } from '@effect/vitest';
import { AwaitingEnum } from '@rondo/contracts';
import { CoreTestLayer, seedCommunity, seedConfig } from '@rondo/core/testing';
import { DbService, adminState } from '@rondo/db';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';
import * as Option from 'effect/Option';

import { DialogService } from '../../src/dialog/service/dialog.service.ts';

const now = new Date('2026-11-25T08:00:00Z');
const later = new Date('2026-11-25T08:31:00Z');

layer(DialogService.layer.pipe(Layer.provideMerge(CoreTestLayer)), { timeout: 60_000 })('admin state', it => {
    it.effect('keeps one row per admin and hands typed input to exactly one reader', () =>
        Effect.gen(function* () {
            const dialogService = yield* DialogService;

            const { communityId } = yield* seedCommunity(seedConfig('state-fc'));
            yield* dialogService.save({
                tgUserId: 1n,
                communityId,
                messageId: 5,
                awaiting: AwaitingEnum.GROUP_TOPIC,
                draft: { chatId: 1 },
                now
            });
            const saved = yield* dialogService.save({
                tgUserId: 1n,
                communityId,
                messageId: 6,
                awaiting: AwaitingEnum.GROUP_TOPIC,
                draft: { chatId: 2 },
                now
            });
            const [first, second] = yield* Effect.all(
                [dialogService.takeAwaiting(1n, saved.revision, now), dialogService.takeAwaiting(1n, saved.revision, now)],
                {
                    concurrency: 2
                }
            );
            const loaded = yield* dialogService.load(1n, now);

            expect(saved.revision).toBe(2);
            expect([first, second].filter(entry => Option.isSome(entry))).toHaveLength(1);
            expect(Option.getOrNull(first)?.awaiting ?? Option.getOrNull(second)?.awaiting).toBe('group_topic');
            expect(Option.getOrNull(loaded)).toMatchObject({ messageId: 6, awaiting: null, draft: { chatId: 2 } });
        })
    );

    it.effect('reports an unreadable live draft without disclosing its contents or changing what the screen reads', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const dialogService = yield* DialogService;
            const { communityId } = yield* seedCommunity(seedConfig('dialog-read'));
            const draft = { obsolete: 'private value' };
            yield* db.insert(adminState).values({ communityId, tgUserId: 99n, draft, revision: 3, expiresAt: later });
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const [live, expired] = yield* Effect.all([dialogService.load(99n, now), dialogService.load(99n, later)], {
                concurrency: 1
            }).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            expect(Option.getOrNull(live)?.draft).toEqual(draft);
            expect(Option.isNone(expired)).toBe(true);
            expect(logs.flat()).toEqual(['dialog_draft_invalid', { communityId, revision: 3 }]);
        })
    );

    it.effect('rejects excess fields on live drafts without advancing the revision', () =>
        Effect.gen(function* () {
            const dialogService = yield* DialogService;

            const { communityId } = yield* seedCommunity(seedConfig('state-invalid'));
            const input = { tgUserId: 4n, communityId, messageId: 1, awaiting: null, now };
            const draft = { chatId: 4, extra: true };
            const failed = yield* Effect.exit(dialogService.save({ ...input, draft }));
            expect(failed._tag).toBe('Failure');
            const saved = yield* dialogService.save({ ...input, draft: { chatId: 4 } });
            const replaced = yield* Effect.exit(dialogService.replace({ ...input, draft }, saved.revision));
            expect(replaced._tag).toBe('Failure');
            const live = yield* dialogService.load(4n, now);
            expect(Option.getOrNull(live)).toMatchObject({ revision: 1, draft: { chatId: 4 } });
        })
    );

    it.effect('lets an expired row go to the assistant and consumes a draft once per revision', () =>
        Effect.gen(function* () {
            const dialogService = yield* DialogService;

            const { communityId } = yield* seedCommunity(seedConfig('state-two-fc'));
            const saved = yield* dialogService.save({
                tgUserId: 2n,
                communityId,
                messageId: 1,
                awaiting: AwaitingEnum.GROUP_TOPIC,
                draft: { chatId: 3 },
                now
            });
            const expired = yield* dialogService.takeAwaiting(2n, saved.revision, later);
            const stale = yield* dialogService.consume(2n, saved.revision + 1, now);
            const [won, lost] = yield* Effect.all(
                [dialogService.consume(2n, saved.revision, now), dialogService.consume(2n, saved.revision, now)],
                {
                    concurrency: 2
                }
            );
            const consumed = yield* dialogService.load(2n, now);
            yield* dialogService.clear(2n);
            const cleared = yield* dialogService.load(2n, now);

            expect(Option.isNone(expired)).toBe(true);
            expect(Option.isNone(stale)).toBe(true);
            expect(Option.isSome(won)).toBe(true);
            expect(Option.isNone(lost)).toBe(true);
            expect(Option.isNone(consumed)).toBe(true);
            expect(Option.isNone(cleared)).toBe(true);
        })
    );

    it.effect('never reuses a revision and writes only over the exact row it loaded', () =>
        Effect.gen(function* () {
            const dialogService = yield* DialogService;

            const { communityId } = yield* seedCommunity(seedConfig('state-identity-fc'));
            const first = yield* dialogService.save({
                tgUserId: 3n,
                communityId,
                messageId: 10,
                awaiting: null,
                draft: { chatId: 1 },
                now
            });
            yield* dialogService.clear(3n);
            const second = yield* dialogService.save({
                tgUserId: 3n,
                communityId,
                messageId: 11,
                awaiting: null,
                draft: { chatId: 2 },
                now
            });
            yield* dialogService.consume(3n, second.revision, now);
            const third = yield* dialogService.save({
                tgUserId: 3n,
                communityId,
                messageId: 12,
                awaiting: null,
                draft: { chatId: 3 },
                now
            });
            const stale = yield* dialogService.replace(
                { tgUserId: 3n, communityId, messageId: 12, awaiting: null, draft: { chatId: 5 }, now },
                second.revision
            );
            yield* dialogService.moveMessage(3n, 99, second.revision);
            yield* dialogService.clear(3n, { messageId: 10, now });
            const kept = yield* dialogService.load(3n, now);
            const fresh = yield* dialogService.replace(
                { tgUserId: 3n, communityId, messageId: 12, awaiting: null, draft: { chatId: 4 }, now },
                third.revision
            );

            expect(second.revision).toBeGreaterThan(first.revision + 1);
            expect(third.revision).toBeGreaterThan(second.revision + 1);
            expect(Option.isNone(stale)).toBe(true);
            expect(Option.getOrNull(kept)).toMatchObject({ messageId: 12, draft: { chatId: 3 }, revision: third.revision });
            expect(Option.getOrNull(fresh)?.revision).toBe(third.revision + 1);
        })
    );
});

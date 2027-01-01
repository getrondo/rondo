import { layer, expect } from '@effect/vitest';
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
            const input = { tgUserId: 1n, communityId, awaiting: AwaitingEnum.GROUP_TOPIC, now };
            const initial = yield* dialogService
                .write({ ...input, messageId: 5, draft: { chatId: 1 } }, null)
                .pipe(Effect.flatMap(Effect.fromOption));
            const saved = yield* dialogService
                .write({ ...input, messageId: 6, draft: { chatId: 2 } }, null)
                .pipe(Effect.flatMap(Effect.fromOption));
            const [first, second] = yield* Effect.all(
                [dialogService.takeAwaiting(1n, saved.revision, now), dialogService.takeAwaiting(1n, saved.revision, now)],
                {
                    concurrency: 2
                }
            );
            const loaded = yield* dialogService.load(1n, now);

            expect(saved.revision).toBeGreaterThan(initial.revision);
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
            const failed = yield* Effect.exit(dialogService.write({ ...input, draft }, null));
            expect(failed._tag).toBe('Failure');
            const saved = yield* dialogService.write({ ...input, draft: { chatId: 4 } }, null).pipe(Effect.flatMap(Effect.fromOption));
            const replaced = yield* Effect.exit(dialogService.write({ ...input, draft }, saved.revision));
            expect(replaced._tag).toBe('Failure');
            const live = yield* dialogService.load(4n, now);
            expect(Option.getOrNull(live)).toMatchObject({ revision: saved.revision, draft: { chatId: 4 } });
        })
    );

    it.effect('lets an expired row go to the assistant and consumes a draft once per revision', () =>
        Effect.gen(function* () {
            const dialogService = yield* DialogService;

            const { communityId } = yield* seedCommunity(seedConfig('state-two-fc'));
            const input = { tgUserId: 2n, communityId, messageId: 1, awaiting: AwaitingEnum.GROUP_TOPIC, draft: { chatId: 3 }, now };
            const saved = yield* dialogService.write(input, null).pipe(Effect.flatMap(Effect.fromOption));
            const expired = yield* dialogService.takeAwaiting(2n, saved.revision, later);
            const stale = yield* dialogService.consume(input, saved.revision + 1);
            const [won, lost] = yield* Effect.all(
                [dialogService.consume(input, saved.revision), dialogService.consume(input, saved.revision)],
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
            const input = { tgUserId: 3n, communityId, awaiting: null, now };
            const save = (messageId: number, chatId: number) =>
                dialogService.write({ ...input, messageId, draft: { chatId } }, null).pipe(Effect.flatMap(Effect.fromOption));
            const first = yield* save(10, 1);
            yield* dialogService.clear(3n);
            const second = yield* save(11, 2);
            yield* dialogService.consume(input, second.revision);
            const third = yield* save(12, 3);
            const stale = yield* dialogService.write({ ...input, messageId: 12, draft: { chatId: 5 } }, second.revision);
            const staleTap = yield* dialogService.matchesMessage(input, { ...second, messageId: null }, { messageId: 99, isCurrent: true });
            expect(staleTap).toBe(false);
            yield* dialogService.clear(3n, { messageId: 10, now });
            const kept = yield* dialogService.load(3n, now);
            const fresh = yield* dialogService.write({ ...input, messageId: 12, draft: { chatId: 4 } }, third.revision);

            expect(second.revision).toBeGreaterThan(first.revision + 1);
            expect(third.revision).toBeGreaterThan(second.revision + 1);
            expect(Option.isNone(stale)).toBe(true);
            expect(Option.getOrNull(kept)).toMatchObject({ messageId: 12, draft: { chatId: 3 }, revision: third.revision });
            expect(Option.getOrNull(fresh)?.revision).toBeGreaterThan(third.revision);
        })
    );
});

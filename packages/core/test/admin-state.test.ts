import { expect, layer } from '@effect/vitest';
import { AwaitingEnum } from '@rondo/contracts';
import { recordTelegram } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import {
    clearAdminState,
    consumeAdminState,
    loadAdminState,
    moveAdminMessage,
    replaceAdminState,
    saveAdminState,
    takeAwaiting
} from '../src/menu/admin-state.repository';
import { CoreTestLayer } from '../src/testing.ts';
import { seedCommunity } from '../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../src/testing/util/seed-config.util.ts';

const now = new Date('2026-11-25T08:00:00Z');
const later = new Date('2026-11-25T08:31:00Z');

layer(CoreTestLayer, { timeout: 60_000 })('admin state', it => {
    it.effect('keeps one row per admin and hands typed input to exactly one reader', () =>
        recordTelegram(function* () {
            const { communityId } = yield* seedCommunity(seedConfig('state-fc'));
            yield* saveAdminState({
                tgUserId: 1n,
                communityId,
                messageId: 5,
                awaiting: AwaitingEnum.GROUP_TOPIC,
                draft: { chatId: 1 },
                now
            });
            const saved = yield* saveAdminState({
                tgUserId: 1n,
                communityId,
                messageId: 6,
                awaiting: AwaitingEnum.GROUP_TOPIC,
                draft: { chatId: 2 },
                now
            });
            const [first, second] = yield* Effect.all([takeAwaiting(1n, saved.revision, now), takeAwaiting(1n, saved.revision, now)], {
                concurrency: 2
            });
            const loaded = yield* loadAdminState(1n, now);

            expect(saved.revision).toBe(2);
            expect([first, second].filter(entry => Option.isSome(entry))).toHaveLength(1);
            expect(Option.getOrNull(first)?.awaiting ?? Option.getOrNull(second)?.awaiting).toBe('group_topic');
            expect(Option.getOrNull(loaded)).toMatchObject({ messageId: 6, awaiting: null, draft: { chatId: 2 } });
        })
    );

    it.effect('rejects excess fields on live drafts without advancing the revision', () =>
        recordTelegram(function* () {
            const { communityId } = yield* seedCommunity(seedConfig('state-invalid'));
            const input = { tgUserId: 4n, communityId, messageId: 1, awaiting: null, now };
            const draft = { chatId: 4, extra: true };
            const failed = yield* Effect.exit(saveAdminState({ ...input, draft }));
            expect(failed._tag).toBe('Failure');
            const saved = yield* saveAdminState({ ...input, draft: { chatId: 4 } });
            const replaced = yield* Effect.exit(replaceAdminState({ ...input, draft }, saved.revision));
            expect(replaced._tag).toBe('Failure');
            const live = yield* loadAdminState(4n, now);
            expect(Option.getOrNull(live)).toMatchObject({ revision: 1, draft: { chatId: 4 } });
        })
    );

    it.effect('lets an expired row go to the assistant and consumes a draft once per revision', () =>
        recordTelegram(function* () {
            const { communityId } = yield* seedCommunity(seedConfig('state-two-fc'));
            const saved = yield* saveAdminState({
                tgUserId: 2n,
                communityId,
                messageId: 1,
                awaiting: AwaitingEnum.GROUP_TOPIC,
                draft: { chatId: 3 },
                now
            });
            const expired = yield* takeAwaiting(2n, saved.revision, later);
            const stale = yield* consumeAdminState(2n, saved.revision + 1, now);
            const [won, lost] = yield* Effect.all(
                [consumeAdminState(2n, saved.revision, now), consumeAdminState(2n, saved.revision, now)],
                {
                    concurrency: 2
                }
            );
            const consumed = yield* loadAdminState(2n, now);
            yield* clearAdminState(2n);
            const cleared = yield* loadAdminState(2n, now);

            expect(Option.isNone(expired)).toBe(true);
            expect(Option.isNone(stale)).toBe(true);
            expect(Option.isSome(won)).toBe(true);
            expect(Option.isNone(lost)).toBe(true);
            expect(Option.isNone(consumed)).toBe(true);
            expect(Option.isNone(cleared)).toBe(true);
        })
    );

    it.effect('never reuses a revision and writes only over the exact row it loaded', () =>
        recordTelegram(function* () {
            const { communityId } = yield* seedCommunity(seedConfig('state-identity-fc'));
            const first = yield* saveAdminState({ tgUserId: 3n, communityId, messageId: 10, awaiting: null, draft: { chatId: 1 }, now });
            yield* clearAdminState(3n);
            const second = yield* saveAdminState({ tgUserId: 3n, communityId, messageId: 11, awaiting: null, draft: { chatId: 2 }, now });
            yield* consumeAdminState(3n, second.revision, now);
            const third = yield* saveAdminState({ tgUserId: 3n, communityId, messageId: 12, awaiting: null, draft: { chatId: 3 }, now });
            const stale = yield* replaceAdminState(
                { tgUserId: 3n, communityId, messageId: 12, awaiting: null, draft: { chatId: 5 }, now },
                second.revision
            );
            yield* moveAdminMessage(3n, 99, second.revision);
            yield* clearAdminState(3n, { messageId: 10, now });
            const kept = yield* loadAdminState(3n, now);
            const fresh = yield* replaceAdminState(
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

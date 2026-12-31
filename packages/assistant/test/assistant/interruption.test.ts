import { expect, layer } from '@effect/vitest';
import { ProposalService, VenueService } from '@rondo/core';
import { CoreTestLayer, seedCommunity, seedConfig } from '@rondo/core/testing';
import { DbService, assistantMessage, pendingAction } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { askAssistant } from '../@generic/util/ask-assistant.util.ts';
import { toolModel } from '../@generic/util/tool-model.util.ts';

const proposal = { toolName: 'propose_create_person', input: { displayName: 'Player' } };

layer(CoreTestLayer, { timeout: 60_000 })('assistant interruption', it => {
    it.effect('aborts a running tool and discards an earlier proposal when the turn times out', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const venues = yield* VenueService;
            const { communityId } = yield* seedCommunity(seedConfig('tools-timeout'));
            const model = toolModel(proposal, { toolName: 'list_venues', input: {} });
            const started = yield* Deferred.make<boolean>();
            const stopped = yield* Deferred.make<boolean>();
            const blocked = Deferred.succeed(started, true).pipe(
                Effect.andThen(Effect.never),
                Effect.onInterrupt(() => Deferred.succeed(stopped, true))
            );
            const fiber = yield* askAssistant(communityId, model).pipe(
                Effect.provideService(VenueService, { ...venues, list: () => blocked }),
                Effect.flip,
                Effect.forkChild
            );

            yield* Deferred.await(started);
            yield* TestClock.adjust('45 seconds');
            const failure = yield* Fiber.join(fiber);
            const interrupted = yield* Deferred.isDone(stopped);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            const messages = yield* db.select().from(assistantMessage);

            expect(failure._tag).toBe('TimeoutError');
            expect(model.doGenerateCalls).toHaveLength(2);
            expect(model.doGenerateCalls[1]?.abortSignal?.aborted).toBe(true);
            expect(interrupted).toBe(true);
            expect(rows).toEqual([]);
            expect(messages).toEqual([]);
        })
    );

    it.effect('rolls back an insert blocked for five seconds inside the transaction', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const pending = yield* ProposalService;
            const { communityId } = yield* seedCommunity(seedConfig('tools-rollback'));
            const inserted = yield* Deferred.make<boolean>();
            const fiber = yield* askAssistant(communityId, toolModel(proposal)).pipe(
                Effect.provideService(ProposalService, {
                    ...pending,
                    propose: input =>
                        pending.propose(input).pipe(
                            Effect.tap(() => Deferred.succeed(inserted, true)),
                            Effect.andThen(Effect.never)
                        )
                }),
                Effect.flip,
                Effect.forkChild
            );

            yield* Deferred.await(inserted);
            yield* TestClock.adjust('5 seconds');
            const failure = yield* Fiber.join(fiber);
            expect(failure._tag).toBe('TimeoutError');
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            expect(rows).toEqual([]);
        })
    );

    it.effect('returns the saved proposal even when the transaction takes another minute to report its commit', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const pending = yield* ProposalService;
            const { communityId } = yield* seedCommunity(seedConfig('tools-commit'));
            const committed = yield* Deferred.make<boolean>();
            const delay = Deferred.succeed(committed, true).pipe(Effect.andThen(Effect.sleep('1 minute')));
            const fiber = yield* askAssistant(communityId, toolModel(proposal)).pipe(
                Effect.provideService(ProposalService, {
                    ...pending,
                    propose: input => pending.propose(input).pipe(Effect.tap(() => db.$client.afterCommit(delay)))
                }),
                Effect.forkChild
            );

            yield* Deferred.await(committed);
            yield* TestClock.adjust('1 minute');
            const reply = yield* Fiber.join(fiber);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));

            expect(rows).toHaveLength(1);
            expect(reply).toMatchObject({ text: 'ok', proposals: [{ actionId: rows[0]?.id }] });
        })
    );
});

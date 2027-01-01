import { expect, layer } from '@effect/vitest';
import { PendingActionStatusEnum, pendingAction, DbService, gameOffer, gamePost, session, telegramPoll, GamePostKindEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import { SessionService, PlayerListService, SessionDeletionService } from '../../src/index.ts';
import { PollService } from '../../src/signup/service/poll.service.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';

const setup = Effect.fn('Test.claimSetup')(function* (slug: string, chatId: number) {
    const { communityId } = yield* seedCommunity(seedConfig(slug));
    yield* linkGroup(communityId, { chatId });
    const sessions = yield* SessionService;
    return {
        communityId,
        group: { chatId: BigInt(chatId), topicId: null },
        approval: ownerApproval,
        note: null,
        approvedSummary: null,
        prepare: sessions.create({
            communityId,
            timezone: 'Europe/Vienna',
            localDate: '2026-12-05',
            localTime: '10:00',
            venueId: null,
            capacityMax: null,
            title: null,
            actorPersonId: null
        }),
        settle: () => Effect.void
    };
});

// Interrupt the caller immediately after commit, before it resumes the next step
const afterCommit = (db: DbService['Service']) => {
    let first = true;
    const interrupt = Effect.withFiberSucceed(fiber => {
        if (first) {
            first = false;
            fiber.interruptUnsafe();
        }
    });
    const transaction: typeof db.transaction = (work, config) => db.transaction(work, config).pipe(Effect.tap(interrupt));
    const withCommunityLock: typeof db.withCommunityLock = (community, work) =>
        db.withCommunityLock(community, work).pipe(Effect.tap(interrupt));
    return new Proxy(db, {
        get(target, key: keyof typeof db): unknown {
            if (key === 'transaction') {
                return transaction;
            }
            if (key === 'withCommunityLock') {
                return withCommunityLock;
            }
            return target[key];
        }
    });
};

layer(CoreTestLayer, { timeout: 60_000 })('poll claim boundaries', it => {
    it.effect('cleans the interrupted creation and unlinks its usual-game offer', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const input = yield* setup('claim-offer', -77_101);
            const { communityId } = input;
            const startsAt = new Date('2026-12-05T09:00:00Z');
            yield* db.insert(gameOffer).values({ communityId, startsAt, dueAt: new Date(0), tgUserId: 42n });
            const service = yield* PollService.make.pipe(Effect.updateService(DbService, afterCommit));
            const exit = yield* service.publish(input).pipe(Effect.forkChild, Effect.flatMap(Fiber.await));
            expect(Exit.hasInterrupts(exit)).toBe(true);
            expect(yield* db.select().from(session).where(eq(session.communityId, communityId))).toEqual([]);
            expect(yield* db.select().from(gameOffer).where(eq(gameOffer.communityId, communityId))).toMatchObject([{ sessionId: null }]);
            expect(recorder.calls).toHaveLength(0);
        })
    );

    it.effect('keeps the first list due if its worker stops after saving the poll', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const input = yield* setup('claim-list', -77_102);
            const service = yield* PollService.make.pipe(
                Effect.updateService(PlayerListService, list => ({ ...list, publishPost: () => Effect.interrupt }))
            );
            const { sessionId } = yield* service.publish(input);
            expect(yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId))).toMatchObject([
                { kind: GamePostKindEnum.LIST, chatId: input.group.chatId, messageId: null }
            ]);
        })
    );

    it.effect('fills an unaddressed placeholder before claiming the first list', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const input = yield* setup('claim-placeholder', -77_104);
            const sessionId = yield* input.prepare;
            yield* db.insert(gamePost).values({ sessionId, kind: GamePostKindEnum.LIST });
            const polls = yield* PollService;
            yield* polls.publish({ ...input, prepare: sessionId });
            expect(recorder.calls.filter(call => call.method === 'sendRichMessage')).toHaveLength(1);
            expect(yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId))).toMatchObject([
                { chatId: input.group.chatId, editingAt: null }
            ]);
        })
    );

    it.effect('releases a deletion interrupted immediately after the claim', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const input = yield* setup('claim-delete', -77_103);
            const polls = yield* PollService;
            const { sessionId } = yield* polls.publish(input);
            yield* db.insert(pendingAction).values({
                communityId: input.communityId,
                requestedByTgUserId: 42n,
                kind: 'create_session',
                payload: {},
                summary: 'Created',
                status: PendingActionStatusEnum.CONFIRMED,
                expiresAt: new Date('2027-01-01'),
                result: { sessionId }
            });
            const service = yield* SessionDeletionService.make.pipe(Effect.updateService(DbService, afterCommit));
            const exit = yield* service
                .deleteGame({
                    communityId: input.communityId,
                    sessionId,
                    today: '2026-11-26',
                    actorPersonId: null,
                    approval: ownerApproval
                })
                .pipe(Effect.forkChild, Effect.flatMap(Fiber.await));
            expect(Exit.hasInterrupts(exit)).toBe(true);
            expect(yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId))).toMatchObject([{ editingAt: null }]);
            expect(yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId))).toMatchObject([{ closedAt: null }]);
        })
    );
});

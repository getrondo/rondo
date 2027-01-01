import { expect, layer } from '@effect/vitest';
import { SessionStatusEnum } from '@rondo/contracts';
import { DbService, pendingAction, pollForward, pollVote, session, telegramPoll, PendingActionStatusEnum } from '@rondo/db';
import { refusal } from '@rondo/telegram/testing';
import { eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';
import * as TestClock from 'effect/testing/TestClock';

import { PollAudienceService } from '../../src/signup/service/poll-audience.service.ts';
import { PollClosureService } from '../../src/signup/service/poll-closure.service.ts';
import { VoteService } from '../../src/signup/service/vote.service.ts';
import { CoreTestLayer, seedGame } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';
import { helpedGroup } from '../@generic/util/helped-group.util.ts';
import { helped } from '../@generic/util/helped.util.ts';

const votedAt = new Date('2026-12-01T10:00:00Z');

layer(CoreTestLayer, { timeout: 60_000 })('poll diagnostics', it => {
    it.effect('keeps option positions and records the vote at the time of the Effect clock', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const votes = yield* VoteService;
            const { sessionId } = yield* seedGame('poll-options');
            const pollId = 'invalid-slot';
            const options = sql`${JSON.stringify([{ private: 'synthetic-value' }, 'in'])}::jsonb`;
            yield* db.insert(telegramPoll).values({ pollId, sessionId, chatId: 42n, messageId: 1, options });
            const messages: unknown[] = [];
            const logger = Logger.make(({ message }) => messages.push(message));
            yield* TestClock.setTime(votedAt.getTime());
            yield* votes
                .applyAnswer({ pollId, user: { id: 45n, firstName: 'Player' }, optionIds: [1] })
                .pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const [vote] = yield* db.select().from(pollVote).where(eq(pollVote.pollId, pollId));

            expect(vote).toMatchObject({ choice: 'yes', votedAt });
            expect(messages.flat()).toEqual(['poll_options_invalid', { sessionId }]);
        })
    );

    it.effect('does not infer permission from malformed cancellation details or log their contents', () =>
        helpedGroup(function* ({ sentTo }) {
            const db = yield* DbService;
            const closures = yield* PollClosureService;
            const { communityId, sessionId } = yield* helped('poll-closure-invalid', -9411, 9411);
            yield* db.insert(telegramPoll).values({ pollId: 'invalid-closure', sessionId, chatId: -9411n, messageId: 1, options: ['in'] });
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            yield* db.insert(pendingAction).values({
                communityId,
                requestedByTgUserId: 42n,
                kind: 'cancel_session',
                payload: { sessionId },
                summary: '',
                status: PendingActionStatusEnum.CONFIRMED,
                expiresAt: votedAt
            });
            const messages: unknown[] = [];
            const logger = Logger.make(({ message }) => messages.push(message));
            const finish = closures.closeFinished(20_000).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            yield* finish;
            expect(messages.flat()).not.toContain('poll_closure_invalid');
            yield* db
                .update(pendingAction)
                .set({ payload: { sessionId, closes: 'synthetic-value' } })
                .where(eq(pendingAction.communityId, communityId));
            yield* finish;

            expect(sentTo(-9411, 'stopPoll')).toBe(0);
            expect(messages.flat()).toContainEqual({ sessionId });
            expect(messages.flat()).toContain('poll_closure_invalid');
            expect(JSON.stringify(messages)).not.toContain('synthetic-value');
        })
    );

    it.effect('marks an already closed poll as settled without a warning', () =>
        helpedGroup(function* ({ recorder }) {
            const db = yield* DbService;
            const closures = yield* PollClosureService;
            const { sessionId } = yield* seedGame('poll-already-closed');
            const pollId = 'already-closed';
            yield* db.insert(telegramPoll).values({ pollId, sessionId, chatId: 42n, messageId: 3, options: ['in'] });
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Request: poll has already been closed'));
            const messages: unknown[] = [];
            const logger = Logger.make(({ message }) => messages.push(message));
            yield* closures.close(sessionId, null).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const [poll] = yield* db.select().from(telegramPoll).where(eq(telegramPoll.pollId, pollId));

            expect(poll?.closedAt).toBeInstanceOf(Date);
            expect(messages.flat()).not.toContain('[poll] not closed');
        })
    );

    it.effect('retains the forward when pinning fails and logs only the failure code', () =>
        helpedGroup(function* ({ recorder }) {
            const db = yield* DbService;
            const audience = yield* PollAudienceService;
            const { sessionId } = yield* helped('poll-pin-failed', -9412, 9412);
            yield* db.insert(telegramPoll).values({ pollId: 'failed-pin', sessionId, chatId: 42n, messageId: 2, options: ['in'] });
            recorder.failures.set('pinChatMessage', refusal('pinChatMessage', 'Bad Request: synthetic-value'));
            const messages: unknown[] = [];
            const logger = Logger.make(({ message }) => messages.push(message));
            const receipt = yield* audience
                .forward(sessionId, { chatId: -9412n, topicId: null }, { resend: null, approval: ownerApproval })
                .pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));

            const [claim] = yield* db.select().from(pollForward).where(eq(pollForward.pollId, 'failed-pin'));
            expect(claim?.messageId).toBe(receipt.messageId);
            expect(messages.flat()).toEqual(['[poll] forward not pinned', 'TelegramApiError pinChatMessage']);
        })
    );
});

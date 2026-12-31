import { expect, layer } from '@effect/vitest';
import { DbService, pollForward, telegramPoll } from '@rondo/db';
import { refusal, makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { SessionService } from '../../src/session/service/session.service.ts';
import { PollAudienceService } from '../../src/signup/service/poll-audience.service.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';

const second = { chatId: -7301n, topicId: null };

const reasonOf = (exit: unknown): string => JSON.stringify(exit);

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const forwardsTo = (chatId: bigint) =>
        recorder.calls.filter(call => call.method === 'forwardMessage' && call.payload.chat_id === Number(chatId)).length;

    return { recorder, forwardsTo };
});

layer(CoreTestLayer, { timeout: 60_000 })('forward claims', it => {
    it.effect('claims a group once, keeps the claim when the result is unknown and frees it after a refusal', () =>
        record(function* ({ recorder, forwardsTo }) {
            const pollAudienceService = yield* PollAudienceService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('forward-claim-fc'));
            yield* linkGroup(communityId, { chatId: Number(second.chatId) });
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-05',
                localTime: '10:00',
                venueId: null,
                capacityMax: null,
                title: null,
                actorPersonId: null
            });
            yield* db
                .insert(telegramPoll)
                .values({ pollId: 'claim-poll', chatId: -7300n, messageId: 5, sessionId, options: ['in', 'out'] });
            const tokenNow = () =>
                db
                    .select({ token: pollForward.token })
                    .from(pollForward)
                    .where(eq(pollForward.pollId, 'claim-poll'))
                    .pipe(Effect.map(([row]) => row?.token ?? ''));
            recorder.failures.set('forwardMessage', new Error('socket hang up'));
            const unknown = yield* pollAudienceService
                .forward(sessionId, second, { resend: null, approval: ownerApproval })
                .pipe(Effect.exit);
            recorder.failures.delete('forwardMessage');
            const again = yield* pollAudienceService
                .forward(sessionId, second, { resend: null, approval: ownerApproval })
                .pipe(Effect.exit);
            const afterAgain = forwardsTo(second.chatId);
            const first = yield* tokenNow();
            recorder.failures.set('forwardMessage', refusal('forwardMessage', 'Bad Request: not enough rights'));
            const refused = yield* pollAudienceService
                .forward(sessionId, second, { resend: first, approval: ownerApproval })
                .pipe(Effect.exit);
            recorder.failures.delete('forwardMessage');
            const claimsAfterRefusal = yield* db.select().from(pollForward).where(eq(pollForward.pollId, 'claim-poll'));
            const ghost = yield* pollAudienceService
                .forward(sessionId, second, { resend: first, approval: ownerApproval })
                .pipe(Effect.exit);
            const afterGhost = forwardsTo(second.chatId);
            recorder.failures.set('forwardMessage', new Error('socket hang up'));
            yield* pollAudienceService.forward(sessionId, second, { resend: null, approval: ownerApproval }).pipe(Effect.exit);
            const second2 = yield* tokenNow();
            yield* pollAudienceService.forward(sessionId, second, { resend: second2, approval: ownerApproval }).pipe(Effect.exit);
            recorder.failures.delete('forwardMessage');
            const stale = yield* pollAudienceService
                .forward(sessionId, second, { resend: second2, approval: ownerApproval })
                .pipe(Effect.exit);
            const afterStale = forwardsTo(second.chatId);
            const sent = yield* pollAudienceService
                .forward(sessionId, second, { resend: yield* tokenNow(), approval: ownerApproval })
                .pipe(Effect.exit);
            const [claim] = yield* db.select().from(pollForward).where(eq(pollForward.pollId, 'claim-poll'));

            expect(reasonOf(unknown)).toContain('forward_uncertain');
            expect(reasonOf(again)).toContain('forward_uncertain');
            expect(afterAgain).toBe(1);
            expect(refused._tag).toBe('Failure');
            expect(claimsAfterRefusal).toEqual([]);
            expect(ghost._tag).toBe('Failure');
            expect(afterGhost).toBe(2);
            expect(second2).not.toBe(first);
            expect(reasonOf(stale)).toContain('forward_uncertain');
            expect(afterStale).toBe(4);
            expect(sent._tag).toBe('Success');
            expect(claim?.messageId).toBeTypeOf('number');
            expect(forwardsTo(second.chatId)).toBe(5);
        })
    );
});

import { expect, layer } from '@effect/vitest';
import { PollChoiceEnum, SessionStatusEnum } from '@rondo/contracts';
import { NoticeService, PollAudienceService, TeamDraftService } from '@rondo/core';
import { linkGroup, seedGame } from '@rondo/core/testing';
import {
    DbService,
    gamePost,
    GamePostKindEnum,
    LineupDeliveryStatusEnum,
    processedUpdate,
    session,
    signup,
    teamDraft,
    telegramPoll
} from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';

import { handleUpdate } from '../../src/update/handler/handle-update.handler.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';

const promotion = Effect.fn('test.promotion')(function* (updateId: number) {
    const db = yield* DbService;
    const pollId = `promotion-${updateId}`;
    const { communityId, sessionId } = yield* seedGame(pollId, 1);
    const chatId = -8950 - updateId;
    yield* linkGroup(communityId, { chatId });
    yield* db.insert(telegramPoll).values({
        sessionId,
        pollId,
        chatId: BigInt(chatId),
        messageId: 1,
        options: [PollChoiceEnum.IN, PollChoiceEnum.OUT]
    });
    const answer = (id: number, update: number, options: number[]) =>
        handleUpdate({
            update_id: update,
            poll_answer: { poll_id: pollId, user: { id, is_bot: false, first_name: `Player ${id}` }, option_ids: options }
        });
    yield* answer(11, updateId - 2, [0]);
    yield* answer(12, updateId - 1, [0]);
    const leave = answer(11, updateId, []);
    const failedLookup = leave.pipe(
        Effect.updateService(PollAudienceService, service => ({ ...service, noticeTargets: () => Effect.die('lookup failed') })),
        Effect.exit
    );

    return { communityId, sessionId, leave, failedLookup };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('promotion delivery', it => {
    it.effect('resumes a committed promotion after a failed lookup and never repeats an uncertain mention', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId, leave, failedLookup } = yield* promotion(3);
            expect(Exit.isFailure(yield* failedLookup)).toBe(true);
            const seats = yield* db.select({ status: signup.status }).from(signup).where(eq(signup.sessionId, sessionId));

            expect(seats.map(row => row.status).toSorted()).toEqual(['in', 'out']);
            expect(recorder.calls).toHaveLength(0);

            recorder.failures.set('sendMessage', new Error('answer lost'));
            yield* leave;
            recorder.failures.clear();
            // Even if settling the lease was lost, a second attempt cannot repeat the send
            yield* db
                .update(processedUpdate)
                .set({ doneAt: null, at: new Date(0) })
                .where(eq(processedUpdate.updateId, 3));
            yield* db.insert(gamePost).values({ sessionId, kind: GamePostKindEnum.LIST, status: LineupDeliveryStatusEnum.SENT });
            expect(Option.isSome(yield* leave)).toBe(true);
            const notices = recorder.calls.filter(call => call.method === 'sendMessage');

            expect(notices).toHaveLength(1);
            expect(notices[0]?.payload.text).toContain('Player 12');
        })
    );

    it.effect('skips the promotion mention when the game was cancelled between attempts', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId, leave, failedLookup } = yield* promotion(6);
            expect(Exit.isFailure(yield* failedLookup)).toBe(true);
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            yield* leave;

            expect(recorder.calls).toHaveLength(0);
        })
    );

    it.effect('records the roster change before a promotion lookup and an interrupted repeat send', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const drafts = yield* TeamDraftService;
            const { communityId, sessionId, leave, failedLookup } = yield* promotion(9);
            yield* drafts.open(communityId, sessionId, null);
            const draft = db.select({ changedAt: teamDraft.changedAt }).from(teamDraft).where(eq(teamDraft.sessionId, sessionId));
            expect(Exit.isFailure(yield* failedLookup)).toBe(true);
            expect((yield* draft)[0]?.changedAt).toBeInstanceOf(Date);
            yield* db.update(teamDraft).set({ changedAt: null }).where(eq(teamDraft.sessionId, sessionId));
            const interrupted = yield* leave.pipe(
                Effect.updateService(NoticeService, service => ({ ...service, notifyPromoted: () => Effect.interrupt })),
                Effect.exit
            );

            expect(Exit.hasInterrupts(interrupted)).toBe(true);
            expect((yield* draft)[0]?.changedAt).toBeInstanceOf(Date);
        })
    );
});

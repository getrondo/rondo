// This poll and the stopPoll of deleteSession run inside a transaction: each ends within 10 seconds and waits at most 3 for a rate limit
import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { PollChoiceEnum, type ActionResultSchema } from '@rondo/contracts';
import { DbService, messageRef, telegramPoll } from '@rondo/db';
import { maxWaitInTransaction } from '@rondo/telegram';
import { and, eq, isNull } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';
import * as Ref from 'effect/Ref';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { causeCodes } from '../@generic/util/cause-codes.util.ts';
import { SessionService } from '../session/service/session.service.ts';
import { writeToChat, type Approval } from '../telegram/write-to-chat';

import { playerList } from './player-list';
import { pollFor, previewOf } from './poll-for';
import { lockSession } from './signup.service';

import type { GroupTargetInterface } from '../@generic/interface/group-target.interface.ts';

interface PublishPollInput<PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements> {
    readonly communityId: string;
    readonly group: GroupTargetInterface;
    readonly approval: Approval;
    readonly note: string | null | undefined;
    readonly approvedSummary: string | null;
    readonly prepare: Effect.Effect<string, PrepareFailure, PrepareRequirements>;
    readonly settle: (
        result: Required<Extract<typeof ActionResultSchema.Type, { readonly messageId: number }>>
    ) => Effect.Effect<void, SettleFailure, SettleRequirements>;
}

export const publishPoll = Effect.fn('Core.publishPoll')(function* <PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements>(
    input: PublishPollInput<PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements>
) {
    const db = yield* DbService;
    const { group: target, approval } = input;
    const { chatId } = target;
    const sentMessage = yield* Ref.make<number | null>(null);
    const isWritten = yield* Ref.make(false);

    const publish = Effect.gen(function* () {
        const sessionService = yield* SessionService;

        const sessionId = yield* input.prepare;

        const open = yield* lockSession(sessionId);

        if (Option.isNone(open)) {
            return yield* ActionFailedError.make({ failure: { code: 'game_over' } });
        }

        const openPolls = yield* db
            .select({ pollId: telegramPoll.pollId })
            .from(telegramPoll)
            .where(and(eq(telegramPoll.sessionId, sessionId), isNull(telegramPoll.closedAt)));

        if (isNotEmptyArray(openPolls)) {
            return yield* ActionFailedError.make({ failure: { code: 'poll_open' } });
        }

        const game = yield* sessionService.require(input.communityId, sessionId);

        if (game.startsAt.getTime() <= (yield* DateTime.nowAsDate).getTime()) {
            return yield* ActionFailedError.make({ failure: { code: 'time_passed' } });
        }

        const poll = yield* pollFor(input.communityId, game, input.note);

        if (isDefined(input.approvedSummary) && input.approvedSummary.split('\n\n').slice(1).join('\n\n') !== previewOf(poll)) {
            return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
        }

        const { messageId, pollId } = yield* writeToChat({
            target,
            approval,
            content: { _tag: 'poll', poll, sessionId },
            options: maxWaitInTransaction
        });
        yield* Ref.set(sentMessage, messageId);
        yield* db.insert(telegramPoll).values({ pollId, chatId, messageId, sessionId, options: [PollChoiceEnum.IN, PollChoiceEnum.OUT] });
        yield* db
            .insert(messageRef)
            .values({ chatId, messageId, purpose: 'poll', entityType: 'session', entityId: sessionId })
            .onConflictDoNothing();
        yield* input.settle({ sessionId, messageId, pollId });
        yield* Ref.set(isWritten, true);

        return { sessionId, messageId };
    });

    const uncertain = ActionFailedError.make({ failure: { code: 'result_uncertain' } });
    const recover = Effect.fn('Core.recoverPoll')(function* (sent: number) {
        const saved = yield* db
            .select({ sessionId: telegramPoll.sessionId })
            .from(telegramPoll)
            .where(and(eq(telegramPoll.chatId, chatId), eq(telegramPoll.messageId, sent)))
            .pipe(Effect.mapError(() => uncertain));

        if (isNotEmptyArray(saved)) {
            return { sessionId: saved[0].sessionId, messageId: sent };
        }

        // Only the commit can have failed, and it may still go through
        if (yield* Ref.get(isWritten)) {
            return yield* uncertain;
        }

        const stopped = yield* Effect.exit(writeToChat({ target, approval, content: { _tag: 'stop_poll', messageId: sent } }));

        return yield* ActionFailedError.make({
            failure: { code: Exit.isSuccess(stopped) ? 'poll_unsaved_closed' : 'poll_unsaved_open' }
        });
    });

    // Roll back before recovery and leave half of the deadline's ten seconds for other finalizers
    const result = yield* Effect.uninterruptibleMask(restore =>
        restore(db.transaction(() => publish)).pipe(
            Effect.catchCause(cause =>
                Effect.gen(function* () {
                    const sent = yield* Ref.get(sentMessage);
                    if (!isDefined(sent)) {
                        return yield* Effect.failCause(cause);
                    }

                    yield* Effect.logError('[poll] sent but not saved', causeCodes(cause));
                    return yield* recover(sent).pipe(Effect.timeoutOrElse({ duration: '5 seconds', orElse: () => uncertain }));
                })
            )
        )
    );

    if (chatId < 0n) {
        yield* playerList
            .publishPost({ sessionId: result.sessionId, target, approval, isAgain: false, now: yield* DateTime.nowAsDate })
            .pipe(Effect.catchCause(() => Effect.logWarning('[list] not published')));
        yield* writeToChat({ target, approval, content: { _tag: 'pin', messageId: result.messageId } }).pipe(
            Effect.catch(error => Effect.logInfo('[poll] not pinned', error))
        );
    }

    return result;
});

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, type ActionResultSchema, PollChoiceEnum } from '@rondo/contracts';
import { DbService, messageRef, telegramPoll, MessagePurposeEnum } from '@rondo/db';
import { maxWaitInTransaction } from '@rondo/telegram';
import { and, eq, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { previewOf } from '../util/preview-of.util.ts';

import { PlayerListService } from './player-list.service.ts';
import { PollTemplateService } from './poll-template.service.ts';
import { SeatService } from './seat.service.ts';

import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { ApprovalType } from '../../chat/type/approval.type.ts';

interface PublishPollInput<PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements> {
    readonly communityId: CommunityIdType;
    readonly group: GroupTargetInterface;
    readonly approval: ApprovalType;
    readonly note: string | null | undefined;
    readonly approvedSummary: string | null;
    readonly prepare: Effect.Effect<SessionIdType, PrepareFailure, PrepareRequirements>;
    readonly settle: (
        result: Required<Extract<typeof ActionResultSchema.Type, { readonly messageId: number }>>
    ) => Effect.Effect<void, SettleFailure, SettleRequirements>;
}

export class PollService extends Context.Service<PollService>()('@rondo/core/PollService', {
    make: Effect.gen(function* () {
        const playerListService = yield* PlayerListService;
        const seatService = yield* SeatService;
        const chatService = yield* ChatService;
        const db = yield* DbService;
        const sessionService = yield* SessionService;
        const pollTemplateService = yield* PollTemplateService;

        const publish = Effect.fn('PollService.publish')(function* <PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements>(
            input: PublishPollInput<PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements>
        ) {
            const { group: target, approval } = input;
            const { chatId } = target;
            const sentMessage = yield* Ref.make<number | null>(null);
            const isWritten = yield* Ref.make(false);

            const send = Effect.gen(function* () {
                const sessionId = yield* input.prepare;

                const open = yield* seatService.lockSession(sessionId);

                if (open._tag === 'None') {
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

                const poll = yield* pollTemplateService.format(input.communityId, game, input.note);

                if (isDefined(input.approvedSummary) && input.approvedSummary.split('\n\n').slice(1).join('\n\n') !== previewOf(poll)) {
                    return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
                }

                const { messageId, pollId } = yield* chatService.write({
                    target,
                    approval,
                    content: { _tag: 'poll', poll, sessionId },
                    options: maxWaitInTransaction
                });
                yield* Ref.set(sentMessage, messageId);
                yield* db
                    .insert(telegramPoll)
                    .values({ pollId, chatId, messageId, sessionId, options: [PollChoiceEnum.IN, PollChoiceEnum.OUT] });
                yield* db
                    .insert(messageRef)
                    .values({ chatId, messageId, purpose: MessagePurposeEnum.POLL, entityType: 'session', entityId: sessionId })
                    .onConflictDoNothing();
                yield* input.settle({ sessionId, messageId, pollId });
                yield* Ref.set(isWritten, true);

                return { sessionId, messageId };
            });

            const uncertain = ActionFailedError.make({ failure: { code: 'result_uncertain' } });
            const recover = Effect.fn('PollService.recover')(function* (sent: number) {
                const saved = yield* db
                    .select({ sessionId: telegramPoll.sessionId })
                    .from(telegramPoll)
                    .where(and(eq(telegramPoll.chatId, chatId), eq(telegramPoll.messageId, sent)))
                    .pipe(
                        Effect.tapError(error => Effect.logWarning('[poll] recovery failed', causeCodes(error))),
                        Effect.mapError(() => uncertain)
                    );

                if (isNotEmptyArray(saved)) {
                    return { sessionId: saved[0].sessionId, messageId: sent };
                }

                // Only the commit can have failed, and it may still go through
                if (yield* Ref.get(isWritten)) {
                    return yield* uncertain;
                }

                const stopped = yield* chatService.write({ target, approval, content: { _tag: 'stop_poll', messageId: sent } }).pipe(
                    Effect.tapCause(cause => Effect.logWarning('[poll] unsaved poll not closed', causeCodes(cause))),
                    Effect.exit
                );

                return yield* ActionFailedError.make({
                    failure: { code: stopped._tag === 'Success' ? 'poll_unsaved_closed' : 'poll_unsaved_open' }
                });
            });

            // Roll back before recovery and leave half of the deadline's ten seconds for other finalizers
            const result = yield* Effect.uninterruptibleMask(restore =>
                restore(db.transaction(() => send)).pipe(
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
                yield* playerListService
                    .publishPost({ sessionId: result.sessionId, target, approval, isAgain: false, now: yield* DateTime.nowAsDate })
                    .pipe(Effect.catchCause(cause => Effect.logWarning('[list] not published', causeCodes(cause))));
                yield* chatService
                    .write({ target, approval, content: { _tag: 'pin', messageId: result.messageId } })
                    .pipe(Effect.catch(error => Effect.logInfo('[poll] not pinned', causeCodes(error))));
            }

            return result;
        });

        return { publish };
    })
}) {
    static readonly layer = Layer.effect(PollService, PollService.make);
}

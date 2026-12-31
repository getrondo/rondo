import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { requestLeaseMs } from '@rondo/core/@generic/constant/request-lease-ms.constant';
import { causeCodes } from '@rondo/core/@generic/util/cause-codes.util';
import { collectListUpdates, refreshLists } from '@rondo/core/signups/player-list';
import { addMillis } from '@rondo/core/utils/add-millis.util';
import { processedUpdate } from '@rondo/db/schema/platform.schema';
import { Db } from '@rondo/db/service/db.service';
import { TelegramApiError } from '@rondo/telegram/error/telegram-api.error';
import { Telegram } from '@rondo/telegram/service/telegram.service';
import { TelegramUpdateSchema, type TelegramUpdate } from '@rondo/telegram/webhook/telegram-update.model';
import { and, eq, gt, isNull, lt, lte, sql } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { noFollowUp } from './context/follow-up';
import { isForeign } from './context/is-foreign';
import { UpdateFailedError } from './error/update-failed.error';
import { UpdateInProgressError } from './error/update-in-progress.error';
import { handleBotMembership } from './handlers/bot-membership.handler';
import { handleCallbackQuery } from './handlers/callback-query.handler';
import { handleChatMember } from './handlers/chat-member.handler';
import { handleGroupMessage } from './handlers/group-message.handler';
import { handlePollAnswer } from './handlers/poll-answer.handler';
import { handlePrivateMessage } from './handlers/private-message.handler';
import { updateShape } from './utils/update-shape.util';

export const maxAttempts = 3;

const claimUpdate = Effect.fn('Bot.claimUpdate')(function* (updateId: number) {
    const db = yield* Db;
    const at = yield* DateTime.nowAsDate;
    const rows = yield* db
        .insert(processedUpdate)
        .values({ updateId, at })
        .onConflictDoUpdate({
            target: processedUpdate.updateId,
            set: { attempts: sql`${processedUpdate.attempts} + 1`, at },
            setWhere: sql`${isNull(processedUpdate.doneAt)}
                and ${lt(processedUpdate.attempts, maxAttempts)}
                and ${lte(processedUpdate.at, addMillis(at, -requestLeaseMs))}`
        })
        .returning({ updateId: processedUpdate.updateId });

    if (isNotEmptyArray(rows)) {
        return true;
    }

    const [running] = yield* db
        .select({ updateId: processedUpdate.updateId })
        .from(processedUpdate)
        .where(
            and(
                eq(processedUpdate.updateId, updateId),
                isNull(processedUpdate.doneAt),
                lt(processedUpdate.attempts, maxAttempts),
                gt(processedUpdate.at, addMillis(at, -requestLeaseMs))
            )
        );

    return isDefined(running) ? yield* UpdateInProgressError.make({ updateId }) : false;
});

const sends = new Set(['sendMessage', 'sendRichMessage', 'sendPoll', 'forwardMessage']);

// A replay after a lost Telegram answer could send a second copy
const settleUpdate = (updateId: number) =>
    Effect.fn('Bot.settleUpdate')(function* <Value, Failure, Requirements>(work: Effect.Effect<Value, Failure, Requirements>) {
        const db = yield* Db;
        let mayHaveSent = false;
        const noteSend = (exit: Exit.Exit<unknown, unknown>) =>
            Effect.sync(() => {
                const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : null;
                mayHaveSent ||=
                    Exit.isSuccess(exit) || Exit.hasInterrupts(exit) || (Schema.is(TelegramApiError)(error) && error.isUncertain);
            });

        return yield* work.pipe(
            Effect.updateService(Telegram, telegram => ({
                ...telegram,
                call: (method, request, options) => {
                    const call = telegram.call(method, request, options);
                    return sends.has(method) ? Effect.onExit(call, noteSend) : call;
                }
            })),
            Effect.onExit(exit =>
                Effect.gen(function* () {
                    const now = yield* DateTime.nowAsDate;
                    const change = Exit.isSuccess(exit) || mayHaveSent ? { doneAt: now } : { at: addMillis(now, -requestLeaseMs) };
                    yield* db.update(processedUpdate).set(change).where(eq(processedUpdate.updateId, updateId));
                })
            )
        );
    });

const route = Effect.fn('Bot.route')(function* (update: TelegramUpdate) {
    if ('message' in update) {
        return yield* update.message.chat.type === 'private' ? handlePrivateMessage(update.message) : handleGroupMessage(update.message);
    }

    if ('poll_answer' in update) {
        yield* handlePollAnswer(update.poll_answer);
    } else if ('chat_member' in update) {
        yield* handleChatMember(update.chat_member);
    } else if ('my_chat_member' in update) {
        yield* handleBotMembership(update.my_chat_member);
    } else {
        yield* handleCallbackQuery(update.callback_query);
    }

    return noFollowUp;
});

const decodeUpdate = Schema.decodeUnknownEffect(TelegramUpdateSchema);
const decodeUpdateId = Schema.decodeUnknownOption(Schema.Struct({ update_id: Schema.Int }));

export const handleUpdate = Effect.fn('Bot.handleUpdate')(function* (payload: unknown) {
    const decoded = yield* Effect.result(decodeUpdate(payload));

    if (Result.isFailure(decoded)) {
        const updateId = Option.map(decodeUpdateId(payload), ({ update_id: id }) => id);
        yield* Effect.logError(
            `[update ${Option.getOrElse(updateId, () => 'without id')}] ignored, its shape is not supported`,
            updateShape(payload, decoded.failure.issue)
        );

        return noFollowUp;
    }

    const update = decoded.success;

    if ((yield* isForeign(update)) || !(yield* claimUpdate(update.update_id))) {
        return noFollowUp;
    }

    const isGroupMessage = 'message' in update && update.message.chat.type !== 'private';
    const { value: followUp, lists } = yield* collectListUpdates(route(update)).pipe(
        settleUpdate(update.update_id),
        Effect.tapCause(cause => Effect.logError(`[update ${update.update_id}] failed`, isGroupMessage ? causeCodes(cause) : cause)),
        Effect.catchCause(cause =>
            Effect.gen(function* () {
                return isGroupMessage && !Cause.hasInterruptsOnly(cause)
                    ? yield* UpdateFailedError.make({ updateId: update.update_id })
                    : yield* Effect.failCause(cause);
            })
        )
    );
    // The next vote can commit while the previous update waits for the group's edit interval
    return lists.size > 0 ? Option.some(refreshLists(lists).pipe(Effect.andThen(Option.getOrElse(followUp, () => Effect.void)))) : followUp;
});

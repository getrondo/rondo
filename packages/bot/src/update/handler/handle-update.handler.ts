import { isDefined, isObject, isString, isNumber } from '@rnw-community/shared';
import { PlayerListService, GamePostService } from '@rondo/core';
import { type TelegramUpdateType, TelegramUpdateSchema } from '@rondo/telegram';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as SchemaIssue from 'effect/SchemaIssue';

import { noFollowUp } from '../../@generic/constant/no-follow-up.constant.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { handleGroupMessage } from '../../group/handler/handle-group-message.handler.ts';
import { MembershipService } from '../../group/service/membership.service.ts';
import { SignupDeliveryService } from '../../notice/service/signup-delivery.service.ts';
import { UpdateFailedError } from '../error/update-failed.error.ts';
import { UpdateLeaseService } from '../service/update-lease.service.ts';

import { handleCallbackQuery } from './handle-callback-query.handler.ts';
import { handlePollAnswer } from './handle-poll-answer.handler.ts';
import { handlePrivateMessage } from './handle-private-message.handler.ts';

import type { processedUpdate } from '@rondo/db';

const route = Effect.fn('Bot.route')(function* (update: TelegramUpdateType, claim: typeof processedUpdate.$inferSelect) {
    const { handleChatMember, handleBotMembership } = yield* MembershipService;

    if ('message' in update) {
        return yield* update.message.chat.type === 'private'
            ? handlePrivateMessage(update.message, claim)
            : handleGroupMessage(update.message);
    }

    if ('poll_answer' in update) {
        yield* handlePollAnswer(update.poll_answer, claim);
    } else if ('chat_member' in update) {
        yield* handleChatMember(update.chat_member);
    } else if ('my_chat_member' in update) {
        yield* handleBotMembership(update.my_chat_member);
    } else {
        yield* handleCallbackQuery(update.callback_query);
    }

    return noFollowUp;
});

const issuesOf = SchemaIssue.makeFormatterStandardSchemaV1();

// Names of fields only: the messages of the issues carry the values
const updateShape = (payload: unknown, issue: SchemaIssue.Issue): { readonly kind: string; readonly path: string } => {
    const kind = isObject(payload) ? Object.keys(payload).find(key => key !== 'update_id' && /^[a-z_]{1,40}$/u.test(key)) : null;
    const paths = issuesOf(issue).issues.map(entry => (entry.path ?? []).filter(part => isString(part) || isNumber(part)));
    const path = paths.find(entry => entry[0] === kind) ?? [];

    return { kind: isDefined(kind) ? kind : 'none', path: path.join('.') };
};

const decodeUpdate = Schema.decodeUnknownEffect(TelegramUpdateSchema);

const decodeUpdateId = Schema.decodeUnknownOption(Schema.Struct({ update_id: Schema.Int }));

export const handleUpdate = Effect.fn('Bot.handleUpdate')(function* (payload: unknown) {
    const { isForeign } = yield* MembershipService;
    const { claimUpdate, settleUpdate } = yield* UpdateLeaseService;

    const playerListService = yield* PlayerListService;

    const decoded = yield* Effect.result(decodeUpdate(payload));

    if (Result.isFailure(decoded)) {
        const updateId = Option.map(decodeUpdateId(payload), ({ update_id: id }) => id);
        yield* Effect.logError(
            'update_shape_unsupported',
            { updateId: Option.getOrNull(updateId) },
            updateShape(payload, decoded.failure.issue)
        );

        return noFollowUp;
    }

    const update = decoded.success;

    if (yield* isForeign(update)) {
        return noFollowUp;
    }

    const claim = yield* claimUpdate(update.update_id, 'poll_answer' in update ? update.poll_answer.poll_id : null);
    if (Option.isNone(claim)) {
        return noFollowUp;
    }

    const isGroupMessage = 'message' in update && update.message.chat.type !== 'private';
    const { deliver } = yield* SignupDeliveryService;
    const { value, lists } = yield* playerListService.collect(route(update, claim.value)).pipe(
        // Let the organizer see the confirmation first. A refusal can still change the group list
        Effect.tap(changes =>
            Effect.all(
                Array.from(changes.polls, id => deliver(id)),
                { concurrency: 1, discard: true }
            ).pipe(Effect.provideService(GamePostService.changedLists, changes))
        ),
        settleUpdate(claim.value),
        Effect.tapCause(cause => Effect.logError('update_failed', failureDetails(cause), { updateId: update.update_id })),
        Effect.catchCause(cause =>
            Effect.gen(function* () {
                return isGroupMessage && !Cause.hasInterruptsOnly(cause)
                    ? yield* UpdateFailedError.make({ updateId: update.update_id })
                    : yield* Effect.failCause(cause);
            })
        )
    );

    type Services = Effect.Services<Option.Option.Value<typeof value>>;
    const followUp: Option.Option<Effect.Effect<void, never, Services>> = value;
    // The next vote can commit while the previous update waits for the group's edit interval
    return lists.size > 0
        ? Option.some(playerListService.refreshLists(lists).pipe(Effect.andThen(Option.getOrElse(followUp, () => Effect.void))))
        : followUp;
});

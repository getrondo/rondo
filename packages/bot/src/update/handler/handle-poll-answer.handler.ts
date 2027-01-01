import { isDefined } from '@rnw-community/shared';
import { VoteService } from '@rondo/core';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { rosterChanged } from '../../notice/handler/roster-changed.handler.ts';
import { UpdateLeaseService } from '../service/update-lease.service.ts';

import type { processedUpdate } from '@rondo/db';
import type { TelegramUpdateType } from '@rondo/telegram';

type PollAnswer = Extract<TelegramUpdateType, { readonly poll_answer: unknown }>['poll_answer'];

export const handlePollAnswer = Effect.fn('Bot.handlePollAnswer')(function* (
    answer: PollAnswer,
    { updateId, promotedPersonIds }: Pick<typeof processedUpdate.$inferSelect, 'updateId' | 'promotedPersonIds'>
) {
    const voteService = yield* VoteService;
    if (!isDefined(answer.user)) {
        return;
    }

    const outcome = yield* isDefined(promotedPersonIds)
        ? voteService.resumePromotion(answer.poll_id, promotedPersonIds)
        : voteService.applyAnswer({
              updateId,
              pollId: answer.poll_id,
              user: toTelegramUser(answer.user),
              optionIds: answer.option_ids
          });

    if (Option.isNone(outcome)) {
        return;
    }

    const now = yield* DateTime.nowAsDate;
    const { claimPromotion } = yield* UpdateLeaseService;
    yield* rosterChanged(outcome.value, now, claimPromotion(updateId));
});

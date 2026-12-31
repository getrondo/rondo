import { isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { causeCodes } from '../@generic/util/cause-codes.util.ts';
import { PollPostService } from '../post/service/poll-post.service.ts';

import { postHtml } from './notifier';

import type { GroupTargetInterface } from '../@generic/interface/group-target.interface.ts';
import type { ApprovalType } from '../chat/type/approval.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

interface Notice {
    readonly approval: ApprovalType;
    readonly locale: `${LocaleEnum}`;
    readonly html: string;
    readonly targets: readonly GroupTargetInterface[];
}

const privately = '👤';

const titlesOf = Effect.fn('Core.titlesOf')(function* (chatIds: readonly bigint[]) {
    const pollPostService = yield* PollPostService;

    const groups = yield* pollPostService.titlesOfChats(chatIds.filter(chatId => chatId < 0n).map(chatId => `${chatId}`));

    return [groups, chatIds.some(chatId => chatId > 0n) ? privately : ''].filter(part => isNotEmptyString(part)).join(', ');
});

// Every destination is tried once, and one that fails does not stop the others
export const deliverNotices = Effect.fn('Core.deliverNotices')(function* (notice: Notice) {
    const outcomes: { readonly chatId: bigint; readonly status: 'sent' | 'refused' | 'uncertain' }[] = [];

    for (const { chatId, topicId } of notice.targets) {
        const status = yield* postHtml({ chatId, topicId }, notice.html, notice).pipe(
            Effect.as('sent' as const),
            Effect.catchTags({
                EffectDrizzleQueryError: error =>
                    Effect.logError('[notice] lookup failed', causeCodes(error)).pipe(Effect.as('refused' as const)),
                ActionFailedError: error => Effect.logWarning('[notice] refused', error.failure.code).pipe(Effect.as('refused' as const)),
                TelegramApiError: error =>
                    Effect.logWarning('[notice] not delivered', { isUncertain: error.isUncertain }).pipe(
                        Effect.as(error.isUncertain ? ('uncertain' as const) : ('refused' as const))
                    )
            })
        );
        outcomes.push({ chatId, status });
    }

    const idsOf = (isSent: boolean) => outcomes.filter(({ status }) => (status === 'sent') === isSent).map(({ chatId }) => chatId);
    const [sent, missed] = [idsOf(true), idsOf(false)];
    const isUnknown = outcomes.some(({ status }) => status === 'uncertain');

    if (isNotEmptyArray(missed) && isEmptyArray(sent)) {
        const isGroup = missed.some(chatId => chatId < 0n);

        if (isUnknown || !isGroup) {
            return yield* ActionFailedError.make({ failure: { code: isUnknown ? 'result_uncertain' : 'telegram_refused' } });
        }
    }

    if (isNotEmptyArray(missed)) {
        return yield* ActionFailedError.make({
            failure: { code: 'notice_missed', chats: yield* titlesOf(missed), sent: isEmptyArray(sent) ? '—' : yield* titlesOf(sent) }
        });
    }

    return sent.length;
});

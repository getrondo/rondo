import { isDefined, isNotEmptyArray, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { type LocaleEnum, SignupStatusEnum } from '@rondo/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { text } from '../../@generic/util/text.util.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { TelegramAccountService } from '../../person/service/telegram-account.service.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
import { SeatService } from '../../signup/service/seat.service.ts';
import { sessionNoticeHtml } from '../util/session-notice-html.util.ts';

import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { ApprovalType } from '../../chat/type/approval.type.ts';
import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';
import type { PromotedPlayerInterface } from '../../signup/interface/promoted-player.interface.ts';

interface Notice {
    readonly approval: ApprovalType;
    readonly locale: LocaleEnum;
    readonly html: string;
    readonly targets: readonly GroupTargetInterface[];
}

const privately = '👤';

export class NoticeService extends Context.Service<NoticeService>()('@rondo/core/NoticeService', {
    make: Effect.gen(function* () {
        const accounts = yield* TelegramAccountService;
        const seats = yield* SeatService;
        const chatService = yield* ChatService;
        const pollPostService = yield* PollPostService;

        const sessionHtml = Effect.fn('NoticeService.sessionHtml')(function* (
            input: Exclude<Parameters<typeof sessionNoticeHtml>[0], { promotion: unknown }>
        ) {
            const sessionId = 'target' in input ? input.target.id : input.after.id;
            const { rows, signed } =
                'minimum' in input ? yield* seats.players(sessionId) : { rows: yield* seats.roster(sessionId), signed: [] };
            const mentions = rows.flatMap(({ status, tgUserId, displayName }) =>
                status !== SignupStatusEnum.OUT && isDefined(tgUserId) ? [{ tgUserId, displayName }] : []
            );
            return sessionNoticeHtml(input, mentions, signed.length);
        });

        const postHtml = Effect.fn('NoticeService.postHtml')(function* (
            target: GroupTargetInterface,
            html: string,
            approval: ApprovalType
        ) {
            const reader = target.chatId > 0n ? yield* accounts.localeOf(target.chatId, null) : null;
            return yield* chatService.write({
                target,
                approval,
                content: {
                    _tag: 'text',
                    html: isDefined(reader) ? `${html}\n\n${text(reader, 'forwardHint')}` : html,
                    hasLinkPreview: true
                }
            });
        });

        const notifyPromoted = Effect.fn('NoticeService.notifyPromoted')(function* (input: {
            readonly target: SessionViewInterface;
            readonly promoted: readonly PromotedPlayerInterface[];
            readonly expanded?: boolean;
            readonly locale: LocaleEnum;
            readonly groups: readonly GroupTargetInterface[];
        }) {
            if (!isNotEmptyArray(input.promoted)) {
                return false;
            }

            const html = sessionNoticeHtml(
                { locale: input.locale, promotion: input.target, expanded: input.expanded === true },
                input.promoted
            );
            let sent = isNotEmptyArray(input.groups);
            for (const group of input.groups) {
                const delivered = yield* postHtml(group, html, { _tag: 'mention' }).pipe(
                    Effect.as(true),
                    Effect.catch(error =>
                        Effect.logWarning('promotion_notice_failed', causeCodes(error), {
                            sessionId: input.target.id,
                            ...(error._tag === 'TelegramApiError' ? { isUncertain: error.isUncertain } : {})
                        }).pipe(Effect.as(false))
                    )
                );
                sent &&= delivered;
            }
            return sent;
        });

        const titlesOf = Effect.fn('NoticeService.titlesOf')(function* (chatIds: readonly bigint[], locale: LocaleEnum) {
            const groups = yield* pollPostService.titlesOfChats(
                chatIds.filter(chatId => chatId < 0n).map(chatId => `${chatId}`),
                locale
            );

            return [groups, chatIds.some(chatId => chatId > 0n) ? privately : ''].filter(part => isNotEmptyString(part)).join(', ');
        });

        // Every destination is tried once, and one that fails does not stop the others
        const deliver = Effect.fn('NoticeService.deliver')(function* (notice: Notice) {
            const outcomes: { readonly chatId: bigint; readonly status: 'sent' | 'refused' | 'uncertain' }[] = [];

            for (const { chatId, topicId } of notice.targets) {
                const status = yield* postHtml({ chatId, topicId }, notice.html, notice.approval).pipe(
                    Effect.as('sent' as const),
                    Effect.catchTags({
                        EffectDrizzleQueryError: error =>
                            Effect.logError('notice_lookup_failed', causeCodes(error)).pipe(Effect.as('refused' as const)),
                        ActionFailedError: error =>
                            Effect.logWarning('notice_refused', error.failure.code).pipe(Effect.as('refused' as const)),
                        TelegramApiError: error =>
                            Effect.logWarning('notice_delivery_failed', causeCodes(error), { isUncertain: error.isUncertain }).pipe(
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
                    failure: {
                        code: 'notice_missed',
                        chats: yield* titlesOf(missed, notice.locale),
                        sent: isEmptyArray(sent) ? '—' : yield* titlesOf(sent, notice.locale)
                    }
                });
            }

            return sent.length;
        });

        return { sessionHtml, notifyPromoted, deliver };
    })
}) {
    static readonly layer = Layer.effect(NoticeService, NoticeService.make);
}

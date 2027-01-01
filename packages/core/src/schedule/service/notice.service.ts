import { isDefined, isNotEmptyArray, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { type LocaleEnum, SignupStatusEnum } from '@rondo/contracts';
import { DbService, person, signup } from '@rondo/db';
import { escapeHtml, mentionHtml } from '@rondo/telegram';
import { and, eq, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { formatSessionLabel } from '../../@generic/util/format-session-label.util.ts';
import { text } from '../../@generic/util/text.util.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { primaryAccount } from '../../person/util/primary-account.util.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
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
        const db = yield* DbService;
        const chatService = yield* ChatService;
        const pollPostService = yield* PollPostService;

        const sessionHtml = Effect.fn('NoticeService.sessionHtml')(function* (input: Parameters<typeof sessionNoticeHtml>[0]) {
            const sessionId = 'target' in input ? input.target.id : input.after.id;
            const account = primaryAccount(db, sessionId);
            const rows = yield* db
                .select({ tgUserId: account.tgUserId, name: person.displayName })
                .from(signup)
                .innerJoin(person, eq(person.id, signup.personId))
                .innerJoin(account, eq(account.personId, signup.personId))
                .where(and(eq(signup.sessionId, sessionId), inArray(signup.status, [SignupStatusEnum.IN, SignupStatusEnum.WAITLISTED])));

            const mentions = rows.map(row => mentionHtml(row.tgUserId, row.name)).join(', ');
            return sessionNoticeHtml(input, mentions);
        });

        const postHtml = Effect.fn('NoticeService.postHtml')(function* (
            target: GroupTargetInterface,
            html: string,
            { locale, approval }: { readonly locale: LocaleEnum; readonly approval: ApprovalType }
        ) {
            return yield* chatService.write({
                target,
                approval,
                content: {
                    _tag: 'text',
                    html: target.chatId > 0n ? `${html}\n\n${text(locale, 'forwardHint')}` : html,
                    hasLinkPreview: true
                }
            });
        });

        const notifyPromoted = Effect.fn('NoticeService.notifyPromoted')(function* (input: {
            readonly target: SessionViewInterface;
            readonly promoted: readonly PromotedPlayerInterface[];
            readonly expanded?: boolean;
            readonly groups: readonly GroupTargetInterface[];
            readonly locale: LocaleEnum;
        }) {
            if (!isNotEmptyArray(input.promoted)) {
                return false;
            }

            const names = input.promoted
                .map(player =>
                    isDefined(player.tgUserId) ? mentionHtml(player.tgUserId, player.displayName) : escapeHtml(player.displayName)
                )
                .join(', ');

            const reason = input.expanded === true ? 'added' : 'promoted';
            const key = input.promoted.length === 1 ? reason : (`${reason}Many` as const);
            const html = `🎉 ${names}, ${text(input.locale, key)} ${escapeHtml(formatSessionLabel(input.locale, input.target))}`;
            let sent = isNotEmptyArray(input.groups);
            for (const group of input.groups) {
                const delivered = yield* postHtml(group, html, { locale: input.locale, approval: { _tag: 'mention' } }).pipe(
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
                const status = yield* postHtml({ chatId, topicId }, notice.html, notice).pipe(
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

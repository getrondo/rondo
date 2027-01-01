import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import {
    NoticePreviewService,
    type TelegramUserInterface,
    CommunityService,
    TelegramAccountService,
    ActionSummaryService,
    ProposalService,
    ChatService,
    PollPostService,
    DecisionService,
    PollClosureService,
    GroupSettingsService,
    SessionService,
    type ActionContextInterface,
    ActionFailedError,
    failureOf,
    fitHtml,
    instantOf,
    addDays,
    formatSessionLabel
} from '@rondo/core';
import { DbService, pendingAction, PendingActionStatusEnum } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import { and, eq, gte, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { actionCallback } from '../../@generic/util/action-callback.util.ts';
import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';

import type { ApprovalRequestType } from '../type/approval-request.type.ts';
import type { SessionIdType, CommunityIdType, ActionSchema, LocaleEnum } from '@rondo/contracts';

const offerMs = 30 * 24 * 60 * 60_000;

const yesLabel = ({ action, approver, groups }: ApprovalRequestType): string => {
    const isQuiet = action._tag === 'delete_session' || action._tag === 'close_poll' || ('notify' in action && !action.notify);
    const where = fitLabel(
        quotedTitles(groups, approver.locale),
        buttonBudget(1) - labelWidth(menuText(approver.locale, 'sendTo', { where: '' }))
    );

    return isQuiet ? menuText(approver.locale, 'requestYes') : menuText(approver.locale, 'sendTo', { where });
};

export class ApprovalService extends Context.Service<ApprovalService>()('@rondo/bot/ApprovalService', {
    make: Effect.gen(function* () {
        const communityService = yield* CommunityService;
        const telegramAccountService = yield* TelegramAccountService;

        const actionSummaryService = yield* ActionSummaryService;
        const proposalService = yield* ProposalService;
        const chatService = yield* ChatService;
        const pollPostService = yield* PollPostService;
        const db = yield* DbService;
        const decisionService = yield* DecisionService;
        const pollClosureService = yield* PollClosureService;
        const groupSettingsService = yield* GroupSettingsService;
        const sessionService = yield* SessionService;
        const noticePreviewService = yield* NoticePreviewService;
        const { sendProposal, sendPrivate, proposalText } = yield* PrivateChatService;
        const { sendTo, tellOwners } = yield* AdminNoticeService;

        const actionContextFor = Effect.fn('ApprovalService.actionContextFor')(function* (communityId: CommunityIdType, requester: bigint) {
            const profile = yield* communityService.profile(communityId);

            return {
                communityId,
                timezone: Option.match(profile, { onNone: () => 'Europe/Vienna', onSome: value => value.timezone }),
                group: yield* communityService.mainGroupOf(communityId),
                groupLocale: yield* communityService.groupLocaleOf(communityId),
                actorPersonId: yield* telegramAccountService.personIdOf(requester),
                requester
            } satisfies ActionContextInterface;
        }, Effect.orDie);

        const proposeToAdmin = Effect.fn('ApprovalService.proposeToAdmin')(function* (
            communityId: CommunityIdType,
            admin: TelegramUserInterface,
            requested: typeof ActionSchema.Type
        ) {
            const action = yield* actionContextFor(communityId, admin.id).pipe(
                Effect.flatMap(context => noticePreviewService.withNotice(requested, context))
            );
            const locale = yield* telegramAccountService.localeOf(admin.id, admin.languageCode);
            const summary = yield* actionSummaryService.describe(action, locale, communityId);
            const actionId = yield* proposalService.propose({ communityId, tgUserId: admin.id, action, summary });
            yield* sendProposal(Number(admin.id), locale, { actionId, summary });
        });

        // The poll itself is the preview of a forward: the text of the game may have changed since it was sent
        const showPoll = Effect.fn('ApprovalService.showPoll')(function* (tgUserId: bigint, action: typeof ActionSchema.Type) {
            const poll = action._tag === 'forward_poll' ? yield* pollPostService.openOf(action.sessionId) : Option.none();

            if (Option.isSome(poll)) {
                const { chatId: fromChatId, messageId, sessionId } = poll.value;
                const target = { chatId: tgUserId, topicId: null };
                yield* chatService
                    .write({ target, approval: null, content: { _tag: 'forward', fromChatId, messageId, sessionId } })
                    .pipe(Effect.catchTag('TelegramApiError', error => ActionFailedError.make({ failure: failureOf(error) })));
            }
        });

        const openOffer = Effect.fn('ApprovalService.openOffer')(function* (
            action: typeof ActionSchema.Type,
            sessionId: SessionIdType,
            tgUserId: bigint
        ) {
            const now = yield* DateTime.nowAsDate;
            const identity = action._tag === 'publish_teams' ? { version: action.version, fingerprint: action.fingerprint } : {};
            const [offer] = yield* db
                .select({ actionId: pendingAction.id, approverTgUserId: pendingAction.approverTgUserId })
                .from(pendingAction)
                .where(
                    and(
                        eq(pendingAction.kind, action._tag),
                        eq(pendingAction.status, PendingActionStatusEnum.PROPOSED),
                        eq(pendingAction.requestedByTgUserId, tgUserId),
                        gte(pendingAction.expiresAt, now),
                        sql`${pendingAction.payload} @> ${JSON.stringify({ sessionId, ...identity, ...('isClosure' in action ? { isClosure: true } : {}) })}::jsonb`
                    )
                );

            return offer;
        });

        // The gate kept the poll of a game open: the approver gets one button that closes it, and nothing more is written
        const offerClosure = Effect.fn('ApprovalService.offerClosure')(function* (sessionId: SessionIdType, deletes: boolean) {
            const game = yield* sessionService.get(sessionId);
            const closes = yield* pollPostService.closureOf(sessionId);

            if (Option.isNone(game) || !isNotEmptyArray(closes.pollIds)) {
                return;
            }

            const { communityId, localDate } = game.value;
            const { timezone } = yield* actionContextFor(communityId, 0n);
            const now = yield* DateTime.nowAsDate;
            const deletableMs = instantOf(addDays(localDate, 1), '00:00', timezone).getTime() - now.getTime();
            const isDeletion = deletes && deletableMs > 0;
            const titles = yield* pollPostService.chatTitles(closes.chatIds);
            const linked = yield* communityService.linkedChatsOf(communityId);
            const isClosable = closes.chatIds.every(chatId => linked.some(chat => String(chat.chatId) === chatId));
            const approver = yield* groupSettingsService.approverOf(communityId).pipe(Effect.map(found => Option.getOrNull(found)));
            const textIn = (locale: LocaleEnum) =>
                menuText(locale, 'openPollLeft', {
                    label: escapeHtml(formatSessionLabel(locale, game.value)),
                    where: escapeHtml(quotedTitles(titles, locale))
                });

            if (isDefined(approver) && isClosable) {
                const { tgUserId, locale } = approver;
                const action: typeof ActionSchema.Type = isDeletion
                    ? { _tag: 'delete_session', sessionId, closes, isClosure: true }
                    : { _tag: 'close_poll', sessionId, closes };

                const summary = yield* actionSummaryService.describe(action, locale, communityId);
                const windowMs = isDeletion ? deletableMs : offerMs;
                const propose = proposalService.propose({ communityId, tgUserId, action, summary, windowMs });

                const actionId = yield* db.withCommunityLock(
                    { id: communityId },
                    openOffer(action, sessionId, tgUserId).pipe(
                        Effect.flatMap(offer => (isDefined(offer) ? Effect.succeed(null) : propose))
                    )
                );

                if (!isDefined(actionId)) {
                    return;
                }

                const button = {
                    text: menuText(locale, isDeletion ? 'openPollDelete' : 'openPollClose'),
                    callback_data: actionCallback.build(actionId, 'y')
                };

                // A deadline during a rate-limit wait must not block a fresh offer for 30 days
                const isDelivered = yield* sendTo(tgUserId, locale, () => ({ text: textIn(locale), keyboard: [[button]] })).pipe(
                    Effect.onError(() => decisionService.closeUnheard(actionId).pipe(Effect.ignore))
                );

                if (isDelivered) {
                    return;
                }

                yield* decisionService.closeUnheard(actionId);
            }

            // Without a button it is told once per game, and the job offers it again
            if (!(yield* pollClosureService.claimNotice(communityId, sessionId))) {
                return;
            }

            const screenIn = (locale: LocaleEnum) => ({ text: textIn(locale), keyboard: [] });
            const isHeard = isDefined(approver) && !isClosable && (yield* sendTo(approver.tgUserId, approver.locale, screenIn));

            if (!isHeard) {
                yield* tellOwners(screenIn);
            }
        });

        const sendRequest = Effect.fn('ApprovalService.sendRequest')(function* (request: ApprovalRequestType) {
            const { actionId, approver, groups, requestedBy, summary } = request;
            const { locale } = approver;
            // Until the send with buttons starts, an interruption leaves nobody able to answer
            const names = yield* telegramAccountService.namesOf([requestedBy]).pipe(
                Effect.tap(() => showPoll(approver.tgUserId, request.action)),
                Effect.onInterrupt(() => decisionService.closeUnheard(actionId, 'unexpected').pipe(Effect.orDie))
            );
            const button = (text: string, answer: 'y' | 'e' | 'n') => ({ text, callback_data: actionCallback.build(actionId, answer) });

            yield* sendPrivate(
                Number(approver.tgUserId),
                fitHtml(
                    [
                        menuText(locale, 'requestTitle', {
                            name: escapeHtml(names.get(String(requestedBy)) ?? ''),
                            where: escapeHtml(quotedTitles(groups, locale))
                        }),
                        '',
                        `<blockquote>${escapeHtml(proposalText(summary))}</blockquote>`,
                        menuText(locale, 'requestNothing')
                    ].join('\n')
                ),
                {
                    parse_mode: 'HTML',
                    link_preview_options: { is_disabled: true },
                    reply_markup: {
                        inline_keyboard: [
                            [button(yesLabel(request), 'y')],
                            [button(menuText(locale, 'requestEdit'), 'e'), button(menuText(locale, 'requestNo'), 'n')]
                        ]
                    }
                }
            );
        });

        return { openOffer, proposeToAdmin, actionContextFor, showPoll, offerClosure, sendRequest };
    })
}) {
    static readonly layer = Layer.effect(ApprovalService, ApprovalService.make);
}

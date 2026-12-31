import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { ActionSchema, type LocaleEnum } from '@rondo/contracts';
import { DecisionService, ProposalService, causeCodes, TelegramAccountService, AccessService } from '@rondo/core';
import { DbService, pendingAction } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { sendPrivate } from '../../context/private-chat';
import { buttonBudget } from '../../utils/button-budget.util';
import { fitLabel } from '../../utils/fit-label.util';
import { labelWidth } from '../../utils/label-width.util';
import { failureText } from '../failure-text';
import { showPoll } from '../game-actions/show-confirm';
import { menuText } from '../menu-text';
import { quotedTitles } from '../new-game/audience';

import { offerClosure } from './closure-offer';
import { tellNoApprover } from './tell';

import type { DecisionOutcomeType } from '../../approval/type/decision-outcome.type.ts';
import type { MenuButton } from '../screen.interface';

type ApprovalRequest = Extract<DecisionOutcomeType, { _tag: 'awaiting' }>['request'];

// Telegram refuses a message over 4096 characters, and the words around the summary need the rest
const summaryLimit = 3500;

const headOf = (summary: string): string => summary.split('\n')[0] ?? '';

const yesLabel = ({ action, approver, groups }: ApprovalRequest): string => {
    const isQuiet = action._tag === 'delete_session' || action._tag === 'close_poll' || ('notify' in action && !action.notify);
    const where = fitLabel(
        quotedTitles(groups, approver.locale),
        buttonBudget(1) - labelWidth(menuText(approver.locale, 'sendTo', { where: '' }))
    );

    return isQuiet ? menuText(approver.locale, 'requestYes') : menuText(approver.locale, 'sendTo', { where });
};

const sendRequest = Effect.fn('Bot.sendRequest')(function* (request: ApprovalRequest) {
    const decisionService = yield* DecisionService;

    const telegramAccountService = yield* TelegramAccountService;

    const { actionId, approver, groups, requestedBy, summary } = request;
    const { locale } = approver;
    // Until the send with buttons starts, an interruption leaves nobody able to answer
    const names = yield* telegramAccountService.namesOf([requestedBy]).pipe(
        Effect.tap(() => showPoll(approver.tgUserId, request.action)),
        Effect.onInterrupt(() => decisionService.closeUnheard(actionId, 'unexpected').pipe(Effect.orDie))
    );
    const button = (text: string, answer: 'y' | 'e' | 'n') => ({ text, callback_data: `act:${actionId}:${answer}` });

    yield* sendPrivate(
        Number(approver.tgUserId),
        [
            menuText(locale, 'requestTitle', {
                name: escapeHtml(names.get(String(requestedBy)) ?? ''),
                where: escapeHtml(quotedTitles(groups, locale))
            }),
            '',
            `<blockquote>${escapeHtml(summary.length > summaryLimit ? `${summary.slice(0, summaryLimit)}…` : summary)}</blockquote>`,
            menuText(locale, 'requestNothing')
        ].join('\n'),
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

export const askApprover = Effect.fn('Bot.askApprover')(function* (request: ApprovalRequest, locale: `${LocaleEnum}`, isRefresh = false) {
    const decisionService = yield* DecisionService;

    const delivery = yield* sendRequest(request).pipe(
        Effect.as('sent' as const),
        Effect.catchTags({
            TelegramApiError: error =>
                Effect.logWarning('[approval] approver not reached', { isUncertain: error.isUncertain }).pipe(
                    Effect.as(error.isUncertain ? ('uncertain' as const) : ('approver_unreachable' as const))
                ),
            ActionFailedError: error =>
                Effect.logWarning('[approval] preview refused', error.failure.code).pipe(Effect.as('approver_unreachable' as const)),
            EffectDrizzleQueryError: error =>
                Effect.logError('[approval] lookup failed', causeCodes(error)).pipe(Effect.as('unexpected' as const))
        })
    );

    const rows: MenuButton[][] = [];
    if (delivery === 'sent' || delivery === 'uncertain') {
        if (isRefresh) {
            return { text: menuText(locale, delivery === 'sent' ? 'requestRefreshed' : 'uncertainPlain'), rows };
        }

        const withdraw = { text: menuText(locale, 'withdraw'), callback_data: `act:${request.actionId}:n` };

        return { text: menuText(locale, 'asked', { name: escapeHtml(request.approver.name) }), rows: [[withdraw]] };
    }

    const failure = yield* decisionService.closeUnheard(request.actionId, delivery);
    if (delivery === 'approver_unreachable') {
        yield* tellNoApprover;
    }

    return { text: failureText(locale, failure).text, rows };
});

const tellAbout = Effect.fn('Bot.tellAbout')(function* (
    { requestedBy, summary }: { readonly requestedBy: bigint; readonly summary: string },
    words: (locale: `${LocaleEnum}`) => string
) {
    const accessService = yield* AccessService;

    for (const { tgUserId, locale } of yield* accessService.recipientsOf([requestedBy])) {
        yield* sendPrivate(Number(tgUserId), `${headOf(summary)}\n\n${words(locale)}`).pipe(
            Effect.catchTag('TelegramApiError', error => Effect.logWarning('[approval] requester not reached', error))
        );
    }
});

const tellTaken = Effect.gen(function* () {
    const proposalService = yield* ProposalService;

    for (const request of yield* proposalService.takeExpired()) {
        yield* tellAbout(request, locale => menuText(locale, 'requestExpired'));
    }
});

export const tellExpired = Effect.fn('Bot.tellExpired')(function* (now: Date) {
    const proposalService = yield* ProposalService;

    yield* proposalService.expireStale(now);
    yield* tellTaken;
});

export const staysOpen = (locale: `${LocaleEnum}`, openIn: string | null): string =>
    isNotEmptyString(openIn) ? `\n${menuText(locale, 'pollStaysOpen', { where: openIn })}` : '';

const decodeAction = Schema.decodeUnknownOption(ActionSchema);

// What the gate kept open is offered to the approver, and again after a ✅ that did not close it
const offerAfter = Effect.fn('Bot.offerAfterOutcome')(function* (outcome: DecisionOutcomeType, payload: unknown) {
    const action = Option.getOrNull(decodeAction(payload));
    const code = outcome._tag === 'failed' ? outcome.failure.code : null;
    const isUnanswered = isDefined(code) || outcome._tag === 'expired';

    if (action?._tag === 'delete_session' && code === 'poll_left_open') {
        yield* offerClosure(action.sessionId, true);
    } else if (action?._tag === 'delete_session' && action.isClosure === true && isUnanswered) {
        yield* offerClosure(action.sessionId, code !== 'not_deletable');
    } else if (action?._tag === 'close_poll' && isUnanswered) {
        yield* offerClosure(action.sessionId, false);
    } else if (action?._tag === 'cancel_session' && outcome._tag === 'done' && isNotEmptyString(outcome.openIn)) {
        yield* offerClosure(action.sessionId, false);
    }
});

export const noteOutcome = Effect.fn('Bot.noteOutcome')(function* (
    outcome: DecisionOutcomeType,
    { actionId, decidedBy, isEdited }: { readonly actionId: string; readonly decidedBy: bigint; readonly isEdited: boolean }
) {
    const db = yield* DbService;
    const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));
    yield* offerAfter(outcome, row?.payload);

    if (outcome._tag === 'expired') {
        yield* tellTaken;
    }

    if (outcome._tag === 'failed' && outcome.failure.code === 'no_approver') {
        yield* tellNoApprover;
    }

    if (outcome._tag === 'rejected' && outcome.requestedBy === decidedBy && isDefined(row?.approverTgUserId)) {
        yield* tellAbout({ ...outcome, requestedBy: row.approverTgUserId }, locale => menuText(locale, 'withdrawn'));
    }

    if ((outcome._tag !== 'done' && outcome._tag !== 'failed' && outcome._tag !== 'rejected') || outcome.requestedBy === decidedBy) {
        return;
    }

    yield* tellAbout(outcome, locale => {
        if (outcome._tag === 'done') {
            return `${menuText(locale, 'requestDone')}${staysOpen(locale, outcome.openIn)}`;
        }

        return outcome._tag === 'failed'
            ? failureText(locale, outcome.failure).text
            : menuText(locale, isEdited ? 'requestEdited' : 'requestRejected');
    });
});

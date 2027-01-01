import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { SessionIdSchema, type ActionIdType, type ActionSchema, type ActionFailureSchema, type LocaleEnum } from '@rondo/contracts';
import { addMillis, ActionSummaryService, causeCodes, DecisionService, ProposalService, GamePostService } from '@rondo/core';
import { DbService, pendingAction } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import { eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { actionCallback } from '../../@generic/util/action-callback.util.ts';
import { failureText } from '../../@generic/util/failure-text.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';
import { staysOpen } from '../util/stays-open.util.ts';

import { ApprovalService } from './approval.service.ts';

import type { FailureTargetInterface } from '../../@generic/interface/failure-target.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { DecisionOutcomeType } from '../type/decision-outcome.type.ts';

const waitingFor = (locale: LocaleEnum, actionId: ActionIdType, name: string) => ({
    text: menuText(locale, 'asked', { name: escapeHtml(name) }),
    rows: [[{ text: menuText(locale, 'withdraw'), callback_data: actionCallback.build(actionId, 'n') }]]
});

const proposalTextLifetimeMs = 30 * 24 * 60 * 60_000;
const hasPoll = Schema.is(Schema.Struct({ sessionId: SessionIdSchema, pollId: Schema.String }));
const hasSession = Schema.is(Schema.Struct({ sessionId: SessionIdSchema }));

export class DecisionOutcomeService extends Context.Service<DecisionOutcomeService>()('@rondo/bot/DecisionOutcomeService', {
    make: Effect.gen(function* () {
        const actionSummaryService = yield* ActionSummaryService;
        const decisionService = yield* DecisionService;
        const proposalService = yield* ProposalService;
        const db = yield* DbService;
        const { openOffer, offerClosure, actionContextFor, sendRequest } = yield* ApprovalService;
        const { tellNoApprover, tellRequester } = yield* AdminNoticeService;

        const tellTaken = Effect.gen(function* () {
            const expired = yield* proposalService.takeExpired();
            yield* Effect.all(
                Array.from(expired, request => tellRequester(request, locale => menuText(locale, 'requestExpired'))),
                { concurrency: 1, discard: true }
            );
        });

        const removeOldTexts = (now: Date) => proposalService.removeTexts(addMillis(now, -proposalTextLifetimeMs));

        const tellExpired = Effect.fn('DecisionOutcomeService.tellExpired')(function* (now: Date) {
            yield* proposalService.expireStale(now);
            yield* tellTaken;
        });

        // What the gate kept open is offered to the approver, and again after a ✅ that did not close it
        const offerAfter = Effect.fn('DecisionOutcomeService.offerAfter')(function* (outcome: DecisionOutcomeType, payload: unknown) {
            const decoded = proposalService.decodeAction(payload);
            if (decoded._tag === 'None') {
                return;
            }

            const action = decoded.value;
            const code = outcome._tag === 'failed' ? outcome.failure.code : null;
            const isUnanswered = isDefined(code) || outcome._tag === 'expired';

            if (action._tag === 'delete_session' && code === 'poll_left_open') {
                yield* offerClosure(action.sessionId, true);
            } else if (action._tag === 'delete_session' && action.isClosure === true && isUnanswered) {
                yield* offerClosure(action.sessionId, code !== 'not_deletable');
            } else if (action._tag === 'close_poll' && isUnanswered) {
                yield* offerClosure(action.sessionId, false);
            } else if (action._tag === 'cancel_session' && outcome._tag === 'done' && isNotEmptyString(outcome.openIn)) {
                yield* offerClosure(action.sessionId, false);
            }
        });

        const noteOutcome = Effect.fn('DecisionOutcomeService.noteOutcome')(function* (
            outcome: DecisionOutcomeType,
            { actionId, decidedBy, isEdited }: { readonly actionId: ActionIdType; readonly decidedBy: bigint; readonly isEdited: boolean }
        ) {
            const [row] = yield* db
                .select({
                    communityId: pendingAction.communityId,
                    payload: pendingAction.payload,
                    approver: pendingAction.approverTgUserId,
                    result: pendingAction.result
                })
                .from(pendingAction)
                .where(eq(pendingAction.id, actionId));

            const sessionId = hasSession(row?.result) ? row.result.sessionId : null;
            if (outcome._tag === 'done' && hasPoll(row?.result)) {
                const changes = yield* GamePostService.changedLists;
                changes?.polls.add(row.result.sessionId);
            }
            const approver = row?.approver;
            yield* offerAfter(outcome, row?.payload);

            if (outcome._tag === 'expired') {
                yield* tellTaken;
            }

            if (outcome._tag === 'failed' && outcome.failure.code === 'no_approver') {
                yield* tellNoApprover;
            }

            if (!isDefined(row)) {
                return sessionId;
            }
            if (outcome._tag === 'rejected' && outcome.requestedBy === decidedBy && isDefined(approver)) {
                yield* tellRequester({ ...row, requestedBy: approver }, locale => menuText(locale, 'withdrawn'));
            }

            if (
                (outcome._tag !== 'done' && outcome._tag !== 'failed' && outcome._tag !== 'rejected') ||
                outcome.requestedBy === decidedBy
            ) {
                return sessionId;
            }

            yield* tellRequester(
                { ...row, requestedBy: outcome.requestedBy },
                locale => {
                    if (outcome._tag === 'done') {
                        return `${menuText(locale, 'requestDone')}${staysOpen(locale, outcome.openIn)}`;
                    }

                    return outcome._tag === 'failed'
                        ? failureText(locale, outcome.failure).text
                        : menuText(locale, isEdited ? 'requestEdited' : 'requestRejected');
                },
                'receipt' in outcome ? outcome.receipt : null
            );

            return sessionId;
        });

        const askApprover = Effect.fn('DecisionOutcomeService.askApprover')(function* (
            request: Parameters<typeof sendRequest>[0],
            locale: LocaleEnum,
            isRefresh = false
        ) {
            const delivery = yield* sendRequest(request).pipe(
                Effect.as('sent' as const),
                Effect.catchTags({
                    TelegramApiError: error =>
                        Effect.logWarning('approval_delivery_failed', causeCodes(error), {
                            actionId: request.actionId,
                            isUncertain: error.isUncertain
                        }).pipe(Effect.as(error.isUncertain ? ('uncertain' as const) : ('approver_unreachable' as const))),
                    ActionFailedError: error =>
                        Effect.logWarning('approval_preview_refused', causeCodes(error), {
                            actionId: request.actionId,
                            code: error.failure.code
                        }).pipe(Effect.as('approver_unreachable' as const)),
                    EffectDrizzleQueryError: error =>
                        Effect.logError('approval_lookup_failed', causeCodes(error), { actionId: request.actionId }).pipe(
                            Effect.as('unexpected' as const)
                        )
                })
            );

            if (delivery === 'sent' || delivery === 'uncertain') {
                if (isRefresh) {
                    return { text: menuText(locale, delivery === 'sent' ? 'requestRefreshed' : 'uncertainPlain'), rows: [] };
                }

                return waitingFor(locale, request.actionId, request.approver.name);
            }

            const failure = yield* decisionService.closeUnheard(request.actionId, delivery);
            if (delivery === 'approver_unreachable') {
                yield* tellNoApprover;
            }

            return { text: failureText(locale, failure).text, rows: [] };
        });

        const runConfirmed = Effect.fn('DecisionOutcomeService.runConfirmed')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.Type,
            context: { readonly summary: string | null; readonly target: FailureTargetInterface; readonly approver?: string }
        ) {
            const summary = context.summary ?? (yield* actionSummaryService.describe(action, user.locale, user.communityId));
            const { communityId, tgUserId, now } = user;
            const create = proposalService
                .propose({ communityId, tgUserId, action, summary, now })
                .pipe(Effect.map(actionId => ({ actionId, approverTgUserId: null })));
            const { actionId, approverTgUserId } = yield* action._tag === 'publish_teams'
                ? db.withCommunityLock(
                      { id: communityId },
                      openOffer(action, action.sessionId, tgUserId).pipe(Effect.filterOrElse(isDefined, () => create))
                  )
                : create;
            if (isDefined(approverTgUserId)) {
                return { _tag: 'asked', ...waitingFor(user.locale, actionId, context.approver ?? '') } as const;
            }
            const outcome = yield* decisionService.decide({
                actionId,
                tgUserId: user.tgUserId,
                confirm: true,
                context: actionContextFor,
                now: user.now
            });

            // A double tap can meet its first tap between the request and its approver
            if (outcome._tag === 'missing' && action._tag === 'publish_teams' && isNotEmptyString(context.approver)) {
                return { _tag: 'asked', ...waitingFor(user.locale, actionId, context.approver) } as const;
            }

            if (outcome._tag === 'awaiting') {
                return { _tag: 'asked', ...(yield* askApprover(outcome.request, user.locale)) } as const;
            }

            const sessionId = yield* noteOutcome(outcome, { actionId, decidedBy: user.tgUserId, isEdited: false });

            if (outcome._tag === 'done') {
                return {
                    _tag: 'done',
                    promotionSent: 'promotionSent' in outcome && outcome.promotionSent === true,
                    note: staysOpen(user.locale, escapeHtml(outcome.openIn ?? '')),
                    sessionId: sessionId ?? ('sessionId' in action ? (action.sessionId ?? null) : null)
                } as const;
            }
            const failed: typeof ActionFailureSchema.Type = outcome._tag === 'failed' ? outcome.failure : { code: 'unexpected' };
            const failure: typeof ActionFailureSchema.Type =
                failed.code === 'notice_missed' ? { ...failed, chats: escapeHtml(failed.chats), sent: escapeHtml(failed.sent) } : failed;
            const postsPoll = action._tag === 'announce_session' || (action._tag === 'create_session' && action.announce);
            const shown =
                failure.code === 'result_uncertain' && !postsPoll
                    ? failureText(user.locale, failure)
                    : failureText(user.locale, failure, { ...context.target, where: escapeHtml(context.target.where) });

            return { _tag: 'failed', ...shown, failure } as const;
        });

        return { runConfirmed, askApprover, tellExpired, removeOldTexts, noteOutcome };
    })
}) {
    static readonly layer = Layer.effect(DecisionOutcomeService, DecisionOutcomeService.make);
}

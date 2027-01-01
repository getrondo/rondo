import { isDefined, isNotEmptyArray, isString } from '@rnw-community/shared';
import { DbService, pendingAction, PendingActionStatusEnum } from '@rondo/db';
import { TelegramApiError } from '@rondo/telegram';
import { and, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { requestLeaseMs } from '../../@generic/constant/request-lease-ms.constant.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { failureOf } from '../../@generic/util/failure-of.util.ts';

import { ActionService } from './action.service.ts';
import { ProposalService } from './proposal.service.ts';

import type { ActionContextInterface } from '../interface/action-context.interface.ts';
import type { ActionIdType, CommunityIdType, ActionFailureSchema, LocaleEnum } from '@rondo/contracts';

const deliveryOf = (result: Effect.Success<ReturnType<ActionService['Service']['run']>>) => {
    const openIn = 'openIn' in result && isString(result.openIn) ? result.openIn : null;
    const promotionSent = 'promotionSent' in result ? result.promotionSent : null;

    return { openIn, ...(isDefined(promotionSent) ? { promotionSent } : {}) };
};

// The approver decides a request that was passed on to them, and the requester no longer
const decidedBy = (tgUserId: bigint) =>
    sql`coalesce(${pendingAction.approverTgUserId}, ${pendingAction.requestedByTgUserId}) = ${tgUserId}`;

// Who asked takes a request back, also after it was refreshed under another id
const latestOf = (actionId: ActionIdType) =>
    sql`coalesce((select old.result ->> 'fresh' from ${pendingAction} old where old.id = ${actionId}::uuid), ${actionId})`;

const withdrawnBy = (tgUserId: bigint, actionId: ActionIdType) =>
    and(eq(pendingAction.requestedByTgUserId, tgUserId), sql`${pendingAction.id}::text = ${latestOf(actionId)}`);

export class DecisionService extends Context.Service<DecisionService>()('@rondo/core/DecisionService', {
    make: Effect.gen(function* () {
        const proposals = yield* ProposalService;
        const actions = yield* ActionService;
        const db = yield* DbService;

        const failProposal = Effect.fn('DecisionService.failProposal')(function* (
            actionId: ActionIdType,
            failure: typeof ActionFailureSchema.Type
        ) {
            yield* db
                .update(pendingAction)
                .set({ status: PendingActionStatusEnum.FAILED, result: { failure } })
                .where(and(eq(pendingAction.id, actionId), eq(pendingAction.status, PendingActionStatusEnum.PROPOSED)));

            return failure;
        });

        const reportCutOff = Effect.fn('DecisionService.reportCutOff')(function* (actionId: ActionIdType, tgUserId: bigint, now: Date) {
            const uncertain: typeof ActionFailureSchema.Type = { code: 'result_uncertain' };
            const decided = and(eq(pendingAction.id, actionId), decidedBy(tgUserId));
            const [cutOff] = yield* db
                .update(pendingAction)
                .set({ status: PendingActionStatusEnum.FAILED, result: { failure: uncertain } })
                .where(
                    and(
                        decided,
                        eq(pendingAction.status, PendingActionStatusEnum.CONFIRMED),
                        lt(pendingAction.decidedAt, addMillis(now, -requestLeaseMs)),
                        isNull(pendingAction.result)
                    )
                )
                .returning({ requestedBy: pendingAction.requestedByTgUserId });

            if (isDefined(cutOff)) {
                return { _tag: 'failed', ...cutOff, summary: '', failure: uncertain } as const;
            }

            // The requester can read a failed handoff, but cannot decide a request passed to the approver
            const unheard = and(
                withdrawnBy(tgUserId, actionId),
                isNotNull(pendingAction.approverTgUserId),
                isNull(pendingAction.decidedAt),
                eq(pendingAction.status, PendingActionStatusEnum.FAILED),
                sql`${pendingAction.result} #>> '{failure,code}' = 'unexpected'`
            );
            const [row] = yield* db
                .select({ status: pendingAction.status })
                .from(pendingAction)
                .where(or(and(decided, eq(pendingAction.status, PendingActionStatusEnum.EXPIRED)), unheard));

            if (row?.status === PendingActionStatusEnum.FAILED) {
                return { _tag: 'unheard' } as const;
            }

            return row?.status === PendingActionStatusEnum.EXPIRED ? ({ _tag: 'expired' } as const) : ({ _tag: 'missing' } as const);
        });

        const decide = Effect.fn('DecisionService.decide')(function* <Requirements>(input: {
            readonly actionId: ActionIdType;
            readonly tgUserId: bigint;
            readonly confirm: boolean;
            readonly locale?: LocaleEnum;
            readonly context: (
                communityId: CommunityIdType,
                requester: bigint
            ) => Effect.Effect<ActionContextInterface, never, Requirements>;
            readonly now?: Date;
        }) {
            const now = input.now ?? (yield* DateTime.nowAsDate);
            const decided = and(eq(pendingAction.id, input.actionId), decidedBy(input.tgUserId));
            const answered = input.confirm ? decided : or(decided, withdrawnBy(input.tgUserId, input.actionId));
            const open = and(answered, eq(pendingAction.status, PendingActionStatusEnum.PROPOSED));
            const [proposed] = yield* db.select().from(pendingAction).where(open);
            if (!isDefined(proposed)) {
                return yield* reportCutOff(input.actionId, input.tgUserId, now);
            }

            const action = yield* proposals.read(proposed);
            const context =
                input.confirm && proposed.expiresAt >= now && Option.isSome(action)
                    ? yield* input.context(proposed.communityId, proposed.requestedByTgUserId)
                    : null;

            // Keep the publication check tied to the original proposal, even if the viewer changes language
            const summary = isDefined(input.locale) ? yield* proposals.displaySummary(proposed, input.locale, action) : proposed.summary;
            if (isDefined(context) && Option.isSome(action)) {
                const passed = yield* proposals.review(proposed, action.value, { context, now }).pipe(
                    Effect.catchTag('ActionFailedError', ({ failure }) =>
                        failProposal(proposed.id, failure).pipe(
                            Effect.as({
                                _tag: 'failed',
                                summary,
                                requestedBy: proposed.requestedByTgUserId,
                                failure
                            } as const)
                        )
                    )
                );

                if (isDefined(passed)) {
                    return passed._tag === 'awaiting' ? { ...passed, viewerSummary: summary } : passed;
                }
            }

            // Capture the session label before an edit or deletion changes it
            const receipt =
                proposed.requestedByTgUserId === input.tgUserId
                    ? null
                    : yield* proposals.receiptFor(proposed, proposed.requestedByTgUserId);
            const decision = Option.isSome(action) ? PendingActionStatusEnum.CONFIRMED : PendingActionStatusEnum.FAILED;
            const [claimed] = yield* db
                .update(pendingAction)
                .set({ status: input.confirm ? decision : PendingActionStatusEnum.REJECTED, decidedAt: now })
                .where(open)
                .returning();

            if (!isDefined(claimed)) {
                return yield* reportCutOff(input.actionId, input.tgUserId, now);
            }

            const { requestedByTgUserId: requestedBy } = claimed;

            if (claimed.expiresAt < now) {
                yield* db.update(pendingAction).set({ status: PendingActionStatusEnum.EXPIRED }).where(eq(pendingAction.id, claimed.id));

                return { _tag: 'expired' } as const;
            }

            if (!input.confirm) {
                return { _tag: 'rejected', summary, requestedBy, receipt, action: Option.getOrNull(action) } as const;
            }

            if (Option.isNone(action) || !isDefined(context)) {
                const failure: typeof ActionFailureSchema.Type = { code: 'unexpected' };
                yield* db.update(pendingAction).set({ result: { failure } }).where(eq(pendingAction.id, claimed.id));

                return { _tag: 'failed', summary, requestedBy, receipt, failure } as const;
            }

            const exit = yield* Effect.exit(
                actions.run(action.value, context, {
                    tgUserId: requestedBy,
                    approval: { _tag: 'approver', tgUserId: input.tgUserId, expiresAt: claimed.expiresAt },
                    summary: claimed.summary,
                    settle: result => db.update(pendingAction).set({ result }).where(eq(pendingAction.id, claimed.id))
                })
            );

            if (Exit.isSuccess(exit)) {
                return { _tag: 'done', summary, requestedBy, receipt, ...deliveryOf(exit.value) } as const;
            }

            const error = Cause.squash(exit.cause);
            const failure = failureOf(error);
            yield* Effect.logError('action_failed', causeCodes(exit.cause), {
                actionId: claimed.id,
                code: failure.code,
                ...(Schema.is(TelegramApiError)(error) ? { isUncertain: error.isUncertain } : {})
            });
            const failed = yield* db
                .update(pendingAction)
                .set({ status: PendingActionStatusEnum.FAILED, result: { failure } })
                .where(and(eq(pendingAction.id, claimed.id), isNull(pendingAction.result)))
                .returning({ id: pendingAction.id });

            // The result is written by a commit whose answer was lost
            if (!isNotEmptyArray(failed)) {
                return { _tag: 'done', summary, requestedBy, receipt, openIn: null } as const;
            }

            return { _tag: 'failed', summary, requestedBy, receipt, failure } as const;
        });

        // A request that never reached the approver is closed, so nothing waits for an answer that cannot come
        const closeUnheard = (actionId: ActionIdType, code: 'approver_unreachable' | 'unexpected' = 'approver_unreachable') =>
            failProposal(actionId, { code });

        return { decide, closeUnheard };
    })
}) {
    static readonly layer = Layer.effect(DecisionService, DecisionService.make);
}

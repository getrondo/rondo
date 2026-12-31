import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { ActionSchema, type ActionFailureSchema, type ActionResultSchema, type LocaleEnum } from '@rondo/contracts';
import { DbService, pendingAction } from '@rondo/db';
import { and, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { requestLeaseMs } from '../@generic/constant/request-lease-ms.constant.ts';
import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { addMillis } from '../@generic/util/add-millis.util.ts';
import { failureOf } from '../@generic/util/failure-of.util.ts';
import { GroupSettingsService } from '../community/service/group-settings.service.ts';
import { isStillShown, withNotice } from '../notify/notice-preview';
import { SessionService } from '../session/service/session.service.ts';

import { describeAction } from './describe-action';
import { kickoffOf, runAdminAction } from './execute-action';
import { groupsTouched } from './groups-touched';

import type { ActionContext } from './action.model';

export interface ApprovalRequest {
    readonly actionId: string;
    readonly requestedBy: bigint;
    readonly groups: readonly string[];
    readonly action: typeof ActionSchema.Type;
    readonly summary: string;
    readonly approver: { readonly tgUserId: bigint; readonly name: string; readonly locale: `${LocaleEnum}` };
}

const decodeAction = Schema.decodeUnknownOption(ActionSchema);
const confirmationWindowMs = 30 * 60_000;

type DecisionSummary = Pick<ApprovalRequest, 'summary' | 'requestedBy'>;

export type DecisionOutcome =
    | { readonly _tag: 'missing' }
    | { readonly _tag: 'expired' }
    | { readonly _tag: 'awaiting'; readonly request: ApprovalRequest }
    | (DecisionSummary & { readonly _tag: 'rejected'; readonly action: typeof ActionSchema.Type | null })
    | (DecisionSummary & { readonly _tag: 'done'; readonly openIn: string | null })
    | (DecisionSummary & { readonly _tag: 'failed'; readonly failure: typeof ActionFailureSchema.Type });

export const proposeAction = Effect.fn('Core.proposeAction')(function* (input: {
    readonly communityId: string;
    readonly tgUserId: bigint;
    readonly action: typeof ActionSchema.Type;
    readonly summary: string;
    readonly now?: Date;
    readonly windowMs?: number;
}) {
    const db = yield* DbService;
    const now = input.now ?? (yield* DateTime.nowAsDate);
    const payload = yield* Schema.encodeEffect(ActionSchema, { onExcessProperty: 'error' })(input.action).pipe(Effect.orDie);
    const [row] = yield* db
        .insert(pendingAction)
        .values({
            communityId: input.communityId,
            requestedByTgUserId: input.tgUserId,
            kind: input.action._tag,
            payload,
            summary: input.summary,
            expiresAt: addMillis(now, input.windowMs ?? confirmationWindowMs)
        })
        .returning({ id: pendingAction.id });

    return row?.id ?? '';
});

// The approver decides a request that was passed on to them, and the requester no longer
const decidedBy = (tgUserId: bigint) =>
    sql`coalesce(${pendingAction.approverTgUserId}, ${pendingAction.requestedByTgUserId}) = ${tgUserId}`;

// Who asked takes a request back, also after it was refreshed under another id
const latestOf = (actionId: string) =>
    sql`coalesce((select old.result ->> 'fresh' from ${pendingAction} old where old.id = ${actionId}::uuid), ${actionId})`;

const withdrawnBy = (tgUserId: bigint, actionId: string) =>
    and(eq(pendingAction.requestedByTgUserId, tgUserId), sql`${pendingAction.id}::text = ${latestOf(actionId)}`);

const failProposal = Effect.fn('Core.failProposal')(function* (actionId: string, failure: typeof ActionFailureSchema.Type) {
    const db = yield* DbService;
    yield* db
        .update(pendingAction)
        .set({ status: 'failed', result: { failure } })
        .where(and(eq(pendingAction.id, actionId), eq(pendingAction.status, 'proposed')));

    return failure;
});

// A write to a group is decided by the approver alone, whoever prepared it
const passOn = Effect.fn('Core.passOn')(function* (
    proposed: typeof pendingAction.$inferSelect,
    action: typeof ActionSchema.Type,
    { context, now }: { readonly context: ActionContext; readonly now: Date }
) {
    const db = yield* DbService;
    const settings = yield* GroupSettingsService;
    const sessions = yield* SessionService;

    const groups = isDefined(proposed.approverTgUserId) ? [] : yield* groupsTouched(action, context);

    if (!isNotEmptyArray(groups)) {
        return null;
    }

    const { id, summary, requestedByTgUserId: requestedBy } = proposed;
    const approver = yield* settings.approverOf(proposed.communityId).pipe(Effect.map(Option.getOrNull));

    if (!isDefined(approver)) {
        return yield* ActionFailedError.make({ failure: { code: 'no_approver' } });
    }

    if (approver.tgUserId === requestedBy) {
        return null;
    }

    const existing = action._tag === 'create_session' ? yield* sessions.findSameGame({ ...action, ...context }) : Option.none();

    if (Option.isSome(existing)) {
        return yield* ActionFailedError.make({ failure: { code: 'game_exists', sessionId: existing.value } });
    }

    const kickoff = yield* kickoffOf(action, context);
    const expiresAt = isDefined(kickoff) && kickoff > now ? kickoff : addMillis(now, confirmationWindowMs);
    const passed = yield* db
        .update(pendingAction)
        .set({ approverTgUserId: approver.tgUserId, expiresAt })
        .where(and(eq(pendingAction.id, id), eq(pendingAction.status, 'proposed'), isNull(pendingAction.approverTgUserId)))
        .returning({ id: pendingAction.id });

    if (!isNotEmptyArray(passed)) {
        return { _tag: 'missing' } as const;
    }

    const request = { actionId: id, action, summary, requestedBy, groups: groups.map(({ title }) => title), approver };
    return { _tag: 'awaiting', request } as const;
});

// A request ends with the kick-off as it is now, and with the designation of its approver
const isRequestOver = Effect.fn('Core.isRequestOver')(function* (
    row: typeof pendingAction.$inferSelect,
    action: typeof ActionSchema.Type,
    { context, now }: { readonly context: ActionContext; readonly now: Date }
) {
    const settings = yield* GroupSettingsService;

    if (!isDefined(row.approverTgUserId)) {
        return false;
    }

    const kickoff = yield* kickoffOf(action, context);

    const started = isDefined(kickoff) && row.createdAt < kickoff && kickoff <= now;

    return started || !(yield* settings.isApproverOf(row.approverTgUserId, row.communityId));
});

// What the approver saw is out of date: they get it as it is now, with a ✅ of its own
const refresh = Effect.fn('Core.refreshRequest')(function* (
    proposed: typeof pendingAction.$inferSelect,
    action: typeof ActionSchema.Type,
    { context, now }: { readonly context: ActionContext; readonly now: Date }
) {
    const db = yield* DbService;
    const settings = yield* GroupSettingsService;

    if (yield* isRequestOver(proposed, action, { context, now })) {
        yield* db
            .update(pendingAction)
            .set({ status: 'expired', decidedAt: now })
            .where(and(eq(pendingAction.id, proposed.id), eq(pendingAction.status, 'proposed')));
        return { _tag: 'expired' } as const;
    }

    if (!isDefined(proposed.approverTgUserId) || (yield* isStillShown(action, context))) {
        return null;
    }

    const approver = yield* settings.approverOf(proposed.communityId);
    if (Option.isNone(approver)) {
        return yield* ActionFailedError.make({ failure: { code: 'no_approver' } });
    }

    const { id, requestedByTgUserId: requestedBy, approverTgUserId, expiresAt } = proposed;
    const replaced = yield* db
        .update(pendingAction)
        .set({ status: 'expired', result: { told: true } })
        .where(and(eq(pendingAction.id, id), eq(pendingAction.status, 'proposed')))
        .returning({ id: pendingAction.id });

    if (!isNotEmptyArray(replaced)) {
        return { _tag: 'missing' } as const;
    }

    const fresh = yield* withNotice(action, context);
    const summary = yield* describeAction(fresh, approver.value.locale, proposed.communityId);
    const actionId = yield* proposeAction({ communityId: proposed.communityId, tgUserId: requestedBy, action: fresh, summary, now });
    yield* db.update(pendingAction).set({ approverTgUserId, expiresAt }).where(eq(pendingAction.id, actionId));
    const older = sql`${id} in (${pendingAction.id}::text, ${pendingAction.result} ->> 'fresh')`;
    const result = { told: true, fresh: actionId } satisfies typeof ActionResultSchema.Type;
    yield* db.update(pendingAction).set({ result }).where(older);
    const groups = (yield* groupsTouched(fresh, context)).map(({ title }) => title);

    return { _tag: 'awaiting', request: { actionId, action: fresh, summary, requestedBy, groups, approver: approver.value } } as const;
});

const reportCutOff = Effect.fn('Core.reportCutOff')(function* (actionId: string, tgUserId: bigint, now: Date) {
    const uncertain: typeof ActionFailureSchema.Type = { code: 'result_uncertain' };
    const decided = and(eq(pendingAction.id, actionId), decidedBy(tgUserId));
    const db = yield* DbService;
    const [cutOff] = yield* db
        .update(pendingAction)
        .set({ status: 'failed', result: { failure: uncertain } })
        .where(
            and(
                decided,
                eq(pendingAction.status, 'confirmed'),
                lt(pendingAction.decidedAt, addMillis(now, -requestLeaseMs)),
                isNull(pendingAction.result)
            )
        )
        .returning({ summary: pendingAction.summary, requestedBy: pendingAction.requestedByTgUserId });

    if (isDefined(cutOff)) {
        return { _tag: 'failed', ...cutOff, failure: uncertain } as const;
    }

    const [row] = yield* db.select({ status: pendingAction.status }).from(pendingAction).where(decided);

    return row?.status === 'expired' ? ({ _tag: 'expired' } as const) : ({ _tag: 'missing' } as const);
});

export const decideAction = Effect.fn('Core.decideAction')(function* <Requirements>(input: {
    readonly actionId: string;
    readonly tgUserId: bigint;
    readonly confirm: boolean;
    readonly context: (communityId: string, requester: bigint) => Effect.Effect<ActionContext, never, Requirements>;
    readonly now?: Date;
}) {
    const db = yield* DbService;
    const now = input.now ?? (yield* DateTime.nowAsDate);
    const decided = and(eq(pendingAction.id, input.actionId), decidedBy(input.tgUserId));
    const answered = input.confirm ? decided : or(decided, withdrawnBy(input.tgUserId, input.actionId));
    const open = and(answered, eq(pendingAction.status, 'proposed'));
    const [proposed] = yield* db.select().from(pendingAction).where(open);
    if (!isDefined(proposed)) {
        return yield* reportCutOff(input.actionId, input.tgUserId, now);
    }

    const action = decodeAction(proposed.payload);
    const context =
        input.confirm && proposed.expiresAt >= now && Option.isSome(action)
            ? yield* input.context(proposed.communityId, proposed.requestedByTgUserId)
            : null;

    if (isDefined(context) && Option.isSome(action)) {
        const passed = yield* db
            .transaction(() =>
                Effect.gen(function* () {
                    return (
                        (yield* passOn(proposed, action.value, { context, now })) ??
                        (yield* refresh(proposed, action.value, { context, now }))
                    );
                })
            )
            .pipe(
                Effect.catchTag('ActionFailedError', ({ failure }) =>
                    failProposal(proposed.id, failure).pipe(
                        Effect.as({
                            _tag: 'failed',
                            summary: proposed.summary,
                            requestedBy: proposed.requestedByTgUserId,
                            failure
                        } as const)
                    )
                )
            );

        if (isDefined(passed)) {
            return passed;
        }
    }

    const decision = Option.isSome(action) ? ('confirmed' as const) : ('failed' as const);
    const [claimed] = yield* db
        .update(pendingAction)
        .set({ status: input.confirm ? decision : 'rejected', decidedAt: now })
        .where(open)
        .returning();

    if (!isDefined(claimed)) {
        return yield* reportCutOff(input.actionId, input.tgUserId, now);
    }

    const { requestedByTgUserId: requestedBy } = claimed;

    if (claimed.expiresAt < now) {
        yield* db.update(pendingAction).set({ status: 'expired' }).where(eq(pendingAction.id, claimed.id));

        return { _tag: 'expired' } as const;
    }

    if (!input.confirm) {
        return { _tag: 'rejected', summary: claimed.summary, requestedBy, action: Option.getOrNull(action) } as const;
    }

    if (Option.isNone(action) || !isDefined(context)) {
        const failure: typeof ActionFailureSchema.Type = { code: 'unexpected' };
        yield* Effect.logError('[action] payload not readable', { kind: claimed.kind });
        yield* db.update(pendingAction).set({ result: { failure } }).where(eq(pendingAction.id, claimed.id));

        return { _tag: 'failed', summary: claimed.summary, requestedBy, failure } as const;
    }

    const exit = yield* Effect.exit(
        runAdminAction(requestedBy, action.value, context, {
            approval: { _tag: 'approver', tgUserId: input.tgUserId, expiresAt: claimed.expiresAt },
            summary: claimed.summary,
            settle: result => db.update(pendingAction).set({ result }).where(eq(pendingAction.id, claimed.id))
        })
    );

    if (Exit.isSuccess(exit)) {
        const openIn = 'openIn' in exit.value && Predicate.isString(exit.value.openIn) ? exit.value.openIn : null;

        return { _tag: 'done', summary: claimed.summary, requestedBy, openIn } as const;
    }

    const failure = failureOf(Cause.squash(exit.cause));
    yield* Effect.logError('[action] failed', exit.cause);
    const failed = yield* db
        .update(pendingAction)
        .set({ status: 'failed', result: { failure } })
        .where(and(eq(pendingAction.id, claimed.id), isNull(pendingAction.result)))
        .returning({ id: pendingAction.id });

    // The result is written by a commit whose answer was lost
    if (!isNotEmptyArray(failed)) {
        return { _tag: 'done', summary: claimed.summary, requestedBy, openIn: null } as const;
    }

    return { _tag: 'failed', summary: claimed.summary, requestedBy, failure } as const;
});

// A request that never reached the approver is closed, so nothing waits for an answer that cannot come
export const closeUnheard = (actionId: string, code: 'approver_unreachable' | 'unexpected' = 'approver_unreachable') =>
    failProposal(actionId, { code });

export const expireStaleActions = Effect.fn('Core.expireStaleActions')(function* (now: Date) {
    const db = yield* DbService;

    yield* db
        .update(pendingAction)
        .set({ status: 'expired' })
        .where(and(eq(pendingAction.status, 'proposed'), lt(pendingAction.expiresAt, now)));
});

// Requests that ended without an answer, each handed out once to tell who asked
export const takeExpiredRequests = Effect.fn('Core.takeExpiredRequests')(function* () {
    const db = yield* DbService;

    return yield* db
        .update(pendingAction)
        .set({ result: { told: true } })
        .where(and(eq(pendingAction.status, 'expired'), isNotNull(pendingAction.approverTgUserId), isNull(pendingAction.result)))
        .returning({ requestedBy: pendingAction.requestedByTgUserId, summary: pendingAction.summary });
});

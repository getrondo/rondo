import { isDefined } from '@rnw-community/shared';
import { ActionSummaryService, DecisionService, ProposalService } from '@rondo/core';
import { DbService, pendingAction } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';

import { actionContextFor } from '../context/action-context';

import { failureText, type FailureTarget } from './failure-text';
import { askApprover, noteOutcome, staysOpen } from './groups/approval';

import type { MenuButton, MenuUser } from './screen.interface';
import type { ActionFailureSchema, ActionSchema } from '@rondo/contracts';

type ConfirmedOutcome =
    | { readonly _tag: 'done'; readonly sessionId: string | null; readonly note: string }
    | { readonly _tag: 'asked'; readonly text: string; readonly rows: MenuButton[][] }
    | { readonly _tag: 'failed'; readonly text: string; readonly uncertain: boolean; readonly failure: typeof ActionFailureSchema.Type };

export const runConfirmed = Effect.fn('Bot.runConfirmed')(function* (
    user: MenuUser,
    action: typeof ActionSchema.Type,
    context: { readonly summary: string | null; readonly target: FailureTarget }
) {
    const actionSummaryService = yield* ActionSummaryService;
    const proposalService = yield* ProposalService;
    const decisionService = yield* DecisionService;

    const db = yield* DbService;
    const summary = context.summary ?? (yield* actionSummaryService.describe(action, user.locale, user.communityId));
    const actionId = yield* proposalService.propose({
        communityId: user.communityId,
        tgUserId: user.tgUserId,
        action,
        summary,
        now: user.now
    });
    const outcome = yield* decisionService.decide({
        actionId,
        tgUserId: user.tgUserId,
        confirm: true,
        context: actionContextFor,
        now: user.now
    });

    if (outcome._tag === 'awaiting') {
        return { _tag: 'asked', ...(yield* askApprover(outcome.request, user.locale)) } satisfies ConfirmedOutcome;
    }

    yield* noteOutcome(outcome, { actionId, decidedBy: user.tgUserId, isEdited: false });

    if (outcome._tag === 'done') {
        const [row] = yield* db.select({ result: pendingAction.result }).from(pendingAction).where(eq(pendingAction.id, actionId));
        const result = row?.result;
        const sessionId = Predicate.hasProperty(result, 'sessionId') && Predicate.isString(result.sessionId) ? result.sessionId : null;

        return {
            _tag: 'done',
            note: staysOpen(user.locale, escapeHtml(outcome.openIn ?? '')),
            sessionId: sessionId ?? ('sessionId' in action && isDefined(action.sessionId) ? action.sessionId : null)
        } satisfies ConfirmedOutcome;
    }

    const failed: typeof ActionFailureSchema.Type = outcome._tag === 'failed' ? outcome.failure : { code: 'unexpected' };
    const failure: typeof ActionFailureSchema.Type =
        failed.code === 'notice_missed' ? { ...failed, chats: escapeHtml(failed.chats), sent: escapeHtml(failed.sent) } : failed;
    const postsPoll = action._tag === 'announce_session' || (action._tag === 'create_session' && action.announce);
    const shown =
        failure.code === 'result_uncertain' && !postsPoll
            ? failureText(user.locale, failure)
            : failureText(user.locale, failure, { ...context.target, where: escapeHtml(context.target.where) });

    return { _tag: 'failed', ...shown, failure } satisfies ConfirmedOutcome;
});

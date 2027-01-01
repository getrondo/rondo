import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type LocaleEnum, type CommunityIdType, ActionSchema, type ActionResultSchema } from '@rondo/contracts';
import { requireStored, DbService, pendingAction, PendingActionStatusEnum } from '@rondo/db';
import { and, eq, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { CommunityService } from '../../community/service/community.service.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';
import { TelegramAccountService } from '../../person/service/telegram-account.service.ts';
import { SessionService } from '../../session/service/session.service.ts';

import { ActionSummaryService } from './action-summary.service.ts';
import { ActionTargetService } from './action-target.service.ts';
import { NoticePreviewService } from './notice-preview.service.ts';

import type { ActionContextInterface } from '../interface/action-context.interface.ts';

const decodeAction = Schema.decodeUnknownOption(ActionSchema);
const confirmationWindowMs = 30 * 60_000;

type StoredAction = Pick<typeof pendingAction.$inferSelect, 'communityId' | 'payload'>;

interface Review {
    readonly context: ActionContextInterface;
    readonly now: Date;
}

export class ProposalService extends Context.Service<ProposalService>()('@rondo/core/ProposalService', {
    make: Effect.gen(function* () {
        const accounts = yield* TelegramAccountService;
        const targets = yield* ActionTargetService;
        const previews = yield* NoticePreviewService;
        const summaries = yield* ActionSummaryService;
        const db = yield* DbService;
        const communityService = yield* CommunityService;
        const settings = yield* GroupSettingsService;
        const sessions = yield* SessionService;

        const read = Effect.fn('ProposalService.read')(function* (row: Pick<typeof pendingAction.$inferSelect, 'id' | 'payload'>) {
            const action = decodeAction(row.payload);
            if (Option.isNone(action)) {
                yield* Effect.logWarning('action_payload_invalid', { actionId: row.id });
            }
            return action;
        });

        const summaryFor = (row: StoredAction, locale: LocaleEnum, action = decodeAction(row.payload)) =>
            Option.isSome(action) ? summaries.describe(action.value, locale, row.communityId) : Effect.succeed('');

        const displaySummary = (row: StoredAction, locale: LocaleEnum, action?: Option.Option<typeof ActionSchema.Type>) =>
            summaryFor(row, locale, action).pipe(Effect.catchTag('ActionFailedError', () => Effect.succeed('')));

        const receiptFor = Effect.fn('ProposalService.receiptFor')(function* (row: StoredAction, requestedBy: bigint) {
            const locale = yield* accounts.localeOf(requestedBy, null);
            const summary = yield* displaySummary(row, locale);
            return { locale, title: summary.split('\n')[0] ?? '' };
        });

        const propose = Effect.fn('ProposalService.propose')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly tgUserId: bigint;
            readonly action: typeof ActionSchema.Type;
            readonly summary: string;
            readonly now?: Date;
            readonly windowMs?: number;
        }) {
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

            return yield* requireStored(row?.id);
        });

        // A write to a group is decided by the approver alone, whoever prepared it
        const passOn = Effect.fn('ProposalService.passOn')(function* (
            proposed: typeof pendingAction.$inferSelect,
            action: typeof ActionSchema.Type,
            { context, now }: Review
        ) {
            const groups = isDefined(proposed.approverTgUserId) ? [] : yield* targets.groupsTouched(action, context);

            if (!isNotEmptyArray(groups)) {
                return null;
            }

            const { id, requestedByTgUserId: requestedBy } = proposed;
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

            const summary = yield* summaryFor(proposed, approver.locale, Option.some(action));
            const kickoff = yield* targets.kickoffOf(action, context);
            const expiresAt = isDefined(kickoff) && kickoff > now ? kickoff : addMillis(now, confirmationWindowMs);
            const passed = yield* db
                .update(pendingAction)
                .set({ approverTgUserId: approver.tgUserId, expiresAt })
                .where(
                    and(
                        eq(pendingAction.id, id),
                        eq(pendingAction.status, PendingActionStatusEnum.PROPOSED),
                        isNull(pendingAction.approverTgUserId)
                    )
                )
                .returning({ id: pendingAction.id });

            if (!isNotEmptyArray(passed)) {
                return { _tag: 'missing' } as const;
            }

            const request = { actionId: id, action, summary, requestedBy, groups: groups.map(({ title }) => title), approver };
            return { _tag: 'awaiting', request } as const;
        });

        // A request ends with the kick-off as it is now, and with the designation of its approver
        const isRequestOver = Effect.fn('ProposalService.isRequestOver')(function* (
            row: typeof pendingAction.$inferSelect,
            action: typeof ActionSchema.Type,
            { context, now }: Review
        ) {
            if (!isDefined(row.approverTgUserId)) {
                return false;
            }

            const kickoff = yield* targets.kickoffOf(action, context);

            const started = isDefined(kickoff) && row.createdAt < kickoff && kickoff <= now;

            return started || !(yield* settings.isApproverOf(row.approverTgUserId, row.communityId));
        });

        // What the approver saw is out of date: they get it as it is now, with a ✅ of its own
        const refresh = Effect.fn('ProposalService.refresh')(function* (
            proposed: typeof pendingAction.$inferSelect,
            action: typeof ActionSchema.Type,
            { context, now }: Review
        ) {
            if (yield* isRequestOver(proposed, action, { context, now })) {
                yield* db
                    .update(pendingAction)
                    .set({ status: PendingActionStatusEnum.EXPIRED, decidedAt: now })
                    .where(and(eq(pendingAction.id, proposed.id), eq(pendingAction.status, PendingActionStatusEnum.PROPOSED)));
                return { _tag: 'expired' } as const;
            }

            if (!isDefined(proposed.approverTgUserId) || (yield* previews.isStillShown(action, context))) {
                return null;
            }

            const approver = yield* settings.approverOf(proposed.communityId);
            if (Option.isNone(approver)) {
                return yield* ActionFailedError.make({ failure: { code: 'no_approver' } });
            }

            const { id, requestedByTgUserId: requestedBy, approverTgUserId, expiresAt } = proposed;
            const replaced = yield* db
                .update(pendingAction)
                .set({ status: PendingActionStatusEnum.EXPIRED, result: { told: true } })
                .where(and(eq(pendingAction.id, id), eq(pendingAction.status, PendingActionStatusEnum.PROPOSED)))
                .returning({ id: pendingAction.id });

            if (!isNotEmptyArray(replaced)) {
                return { _tag: 'missing' } as const;
            }

            const fresh = yield* previews.withNotice(action, context);
            const summary = yield* summaryFor(proposed, approver.value.locale, Option.some(fresh));
            const actionId = yield* propose({ communityId: proposed.communityId, tgUserId: requestedBy, action: fresh, summary, now });
            yield* db.update(pendingAction).set({ approverTgUserId, expiresAt }).where(eq(pendingAction.id, actionId));
            const older = sql`${id} in (${pendingAction.id}::text, ${pendingAction.result} ->> 'fresh')`;
            const result = { told: true, fresh: actionId } satisfies typeof ActionResultSchema.Type;
            yield* db.update(pendingAction).set({ result }).where(older);
            const groups = (yield* targets.groupsTouched(fresh, context)).map(({ title }) => title);

            return {
                _tag: 'awaiting',
                request: { actionId, action: fresh, summary, requestedBy, groups, approver: approver.value }
            } as const;
        });

        const review = Effect.fn('ProposalService.review')(function* (
            proposed: typeof pendingAction.$inferSelect,
            action: typeof ActionSchema.Type,
            input: Review
        ) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    return (yield* passOn(proposed, action, input)) ?? (yield* refresh(proposed, action, input));
                })
            );
        });

        // What was proposed for this group while the bot wrote only privately must be shown and approved again
        const dropProposals = Effect.fn('ProposalService.dropProposals')(function* (communityId: CommunityIdType, chatId: bigint) {
            const group = yield* communityService.mainGroupOf(communityId);
            const proposed = yield* db
                .select({ id: pendingAction.id, payload: pendingAction.payload })
                .from(pendingAction)
                .where(
                    and(
                        eq(pendingAction.communityId, communityId),
                        eq(pendingAction.status, PendingActionStatusEnum.PROPOSED),
                        ne(pendingAction.kind, 'close_poll')
                    )
                );

            for (const row of proposed) {
                const action = yield* read(row);
                const touched = Option.isSome(action) ? yield* targets.groupsTouched(action.value, { communityId, group }) : [];

                if (touched.some(chat => chat.chatId === chatId)) {
                    yield* db
                        .update(pendingAction)
                        .set({ status: PendingActionStatusEnum.EXPIRED })
                        .where(and(eq(pendingAction.id, row.id), eq(pendingAction.status, PendingActionStatusEnum.PROPOSED)));
                }
            }
        });

        const expireStale = Effect.fn('ProposalService.expireStale')(function* (now: Date) {
            yield* db
                .update(pendingAction)
                .set({ status: PendingActionStatusEnum.EXPIRED })
                .where(and(eq(pendingAction.status, PendingActionStatusEnum.PROPOSED), lt(pendingAction.expiresAt, now)));
        });

        // Requests that ended without an answer, each handed out once to tell who asked
        const takeExpired = Effect.fn('ProposalService.takeExpired')(function* () {
            return yield* db
                .update(pendingAction)
                .set({ result: { told: true } })
                .where(
                    and(
                        eq(pendingAction.status, PendingActionStatusEnum.EXPIRED),
                        isNotNull(pendingAction.approverTgUserId),
                        isNull(pendingAction.result)
                    )
                )
                .returning({
                    requestedBy: pendingAction.requestedByTgUserId,
                    communityId: pendingAction.communityId,
                    payload: pendingAction.payload
                });
        });

        const removeTexts = Effect.fn('ProposalService.removeTexts')(function* (createdBefore: Date) {
            const kept = sql`(
        select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
        from jsonb_each(${pendingAction.payload})
        where key in ('_tag', 'chatId', 'topicId', 'sessionId', 'closes')
    )`;

            yield* db
                .update(pendingAction)
                .set({ summary: '', payload: kept })
                .where(
                    and(
                        ne(pendingAction.status, PendingActionStatusEnum.PROPOSED),
                        ne(pendingAction.summary, ''),
                        lt(pendingAction.createdAt, createdBefore)
                    )
                );
        });

        return { read, decodeAction, displaySummary, receiptFor, propose, review, dropProposals, expireStale, takeExpired, removeTexts };
    })
}) {
    static readonly layer = Layer.effect(ProposalService, ProposalService.make);
}

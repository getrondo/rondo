import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, DraftSchema, type AwaitingEnum } from '@rondo/contracts';
import { addMillis } from '@rondo/core';
import { DbService, adminState } from '@rondo/db';
import { and, eq, gt, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

interface DialogInput {
    readonly tgUserId: bigint;
    readonly communityId: CommunityIdType;
    readonly messageId: number | null;
    readonly awaiting: AwaitingEnum | null;
    readonly draft: typeof DraftSchema.Type;
    readonly now: Date;
}

const lifetimeMs = 30 * 60_000;
// Rows are never deleted, so a revision is never handed out twice
const gone = new Date(0);
const nextRevision = sql`${adminState.revision} + 1`;

const isDraft = Schema.is(DraftSchema);
const encodeDraft = Schema.encodeEffect(DraftSchema, { onExcessProperty: 'error' });

export class DialogService extends Context.Service<DialogService>()('@rondo/bot/DialogService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const valuesOf = Effect.fn('DialogService.valuesOf')(function* (input: DialogInput) {
            const draft = yield* encodeDraft(input.draft).pipe(Effect.orDie);

            return {
                communityId: input.communityId,
                messageId: input.messageId,
                awaiting: input.awaiting,
                draft,
                expiresAt: addMillis(input.now, lifetimeMs)
            };
        });

        const save = Effect.fn('DialogService.save')(function* (input: DialogInput) {
            const values = yield* valuesOf(input);
            const [row] = yield* db
                .insert(adminState)
                .values({ tgUserId: input.tgUserId, revision: 1, ...values })
                .onConflictDoUpdate({ target: adminState.tgUserId, set: { ...values, revision: nextRevision } })
                .returning();

            return row ?? { tgUserId: input.tgUserId, revision: 0, ...values };
        });

        const replace = Effect.fn('DialogService.replace')(function* (input: DialogInput, expected: number) {
            const values = yield* valuesOf(input);
            const [row] = yield* db
                .update(adminState)
                .set({ ...values, revision: nextRevision })
                .where(and(eq(adminState.tgUserId, input.tgUserId), eq(adminState.revision, expected)))
                .returning();

            return Option.fromNullishOr(row);
        });

        // With an expected revision the write lands only on the row that was loaded
        const write = (input: DialogInput, expected: number | null) =>
            isDefined(expected) ? replace(input, expected) : save(input).pipe(Effect.asSome);

        const read = Effect.fn('DialogService.read')(function* (tgUserId: bigint, scope: SQL | undefined, purpose: 'screen' | 'stale') {
            const [row] = yield* db
                .select()
                .from(adminState)
                .where(and(eq(adminState.tgUserId, tgUserId), scope));

            if (purpose === 'screen' && isDefined(row) && !isDraft(row.draft)) {
                yield* Effect.logWarning('dialog_draft_invalid', { communityId: row.communityId, revision: row.revision });
            }

            return Option.fromNullishOr(row);
        });

        const load = (tgUserId: bigint, now: Date, purpose: 'screen' | 'stale' = 'screen') =>
            read(tgUserId, gt(adminState.expiresAt, now), purpose);

        // Only the private message that consumed the input can recover its reply after a refusal
        const loadInput = ({ tgUserId, communityId, now }: Pick<DialogInput, 'tgUserId' | 'communityId' | 'now'>, messageId: number) => {
            const waiting = and(gt(adminState.expiresAt, now), isNotNull(adminState.awaiting));
            const consumed = and(
                eq(adminState.communityId, communityId),
                eq(adminState.messageId, messageId),
                eq(adminState.expiresAt, gone),
                isNull(adminState.awaiting)
            );

            return read(tgUserId, or(waiting, consumed), 'screen');
        };

        const takeAwaiting = Effect.fn('DialogService.takeAwaiting')(function* (tgUserId: bigint, revision: number, now: Date) {
            const live = yield* load(tgUserId, now);

            if (Option.isNone(live) || !isDefined(live.value.awaiting) || live.value.revision !== revision) {
                return Option.none<typeof adminState.$inferSelect>();
            }

            const [taken] = yield* db
                .update(adminState)
                .set({ awaiting: null, revision: live.value.revision + 1, expiresAt: addMillis(now, lifetimeMs) })
                .where(and(eq(adminState.tgUserId, tgUserId), eq(adminState.revision, live.value.revision), isNotNull(adminState.awaiting)))
                .returning();

            return Option.fromNullishOr(taken).pipe(Option.map(row => ({ ...row, awaiting: live.value.awaiting })));
        });

        const consume = Effect.fn('DialogService.consume')(function* (
            { tgUserId, now }: Pick<DialogInput, 'tgUserId' | 'now'>,
            revision: number,
            inputMessageId?: number
        ) {
            const [row] = yield* db
                .update(adminState)
                .set({ awaiting: null, expiresAt: gone, revision: nextRevision, messageId: inputMessageId })
                .where(and(eq(adminState.tgUserId, tgUserId), eq(adminState.revision, revision), gt(adminState.expiresAt, now)))
                .returning();

            return Option.fromNullishOr(row);
        });

        const moveMessage = Effect.fn('DialogService.moveMessage')(function* (tgUserId: bigint, messageId: number, revision: number) {
            yield* db
                .update(adminState)
                .set({ messageId })
                .where(and(eq(adminState.tgUserId, tgUserId), eq(adminState.revision, revision)));
        });

        // With a message, only a draft on that message (or on none, or an expired one) is cleared
        const clear = Effect.fn('DialogService.clear')(function* (
            tgUserId: bigint,
            scope?: { readonly messageId: number; readonly now: Date }
        ) {
            const onMessage = isDefined(scope)
                ? [or(isNull(adminState.messageId), eq(adminState.messageId, scope.messageId), lte(adminState.expiresAt, scope.now))]
                : [];

            yield* db
                .update(adminState)
                .set({ awaiting: null, draft: {}, messageId: null, expiresAt: gone, revision: nextRevision })
                .where(and(eq(adminState.tgUserId, tgUserId), ...onMessage));
        });

        return { write, load, loadInput, takeAwaiting, consume, moveMessage, clear };
    })
}) {
    static readonly layer = Layer.effect(DialogService, DialogService.make);
}

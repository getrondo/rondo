import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, DraftSchema, type AwaitingEnum } from '@rondo/contracts';
import { addMillis } from '@rondo/core';
import { DbService, adminState, gameOffer, community } from '@rondo/db';
import { and, eq, gt, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import type { offerCallback } from '../../@generic/util/offer-callback.util.ts';

interface DialogInput {
    readonly tgUserId: bigint;
    readonly communityId: CommunityIdType;
    readonly messageId: number | null;
    readonly awaiting: AwaitingEnum | null;
    readonly draft: typeof DraftSchema.Type;
    readonly now: Date;
    readonly offerAt?: Date | undefined;
}

type OfferUser = Pick<DialogInput, 'tgUserId' | 'communityId' | 'now'>;

const lifetimeMs = 30 * 60_000;
// Rows are never deleted, so a revision is never handed out twice
const gone = new Date(0);
const nextRevision = sql`${adminState.revision} + 1`;

const isDraft = Schema.is(DraftSchema);
const encodeDraft = Schema.encodeEffect(DraftSchema, { onExcessProperty: 'error' });

const claimKey = (user: OfferUser, startsAt: Date) =>
    and(eq(gameOffer.tgUserId, user.tgUserId), eq(gameOffer.communityId, user.communityId), eq(gameOffer.startsAt, startsAt));

const busy = (row: typeof adminState.$inferSelect, now: Date) => row.expiresAt > now && !Schema.is(DraftSchema.cases.done)(row.draft);

export class DialogService extends Context.Service<DialogService>()('@rondo/bot/DialogService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const valuesOf = Effect.fn('DialogService.valuesOf')(function* (input: DialogInput) {
            const draft = yield* encodeDraft(input.draft).pipe(Effect.orDie);

            const expiresAt = addMillis(input.now, lifetimeMs);
            return {
                communityId: input.communityId,
                messageId: input.messageId,
                awaiting: input.awaiting,
                draft,
                expiresAt
            };
        });

        const save = Effect.fn('DialogService.save')(function* (input: DialogInput) {
            const values = yield* valuesOf(input);
            const [row] = yield* db
                .insert(adminState)
                .values({ tgUserId: input.tgUserId, revision: 1, ...values })
                .onConflictDoUpdate({ target: adminState.tgUserId, set: { ...values, revision: nextRevision } })
                .returning();

            return row ?? { tgUserId: input.tgUserId, revision: 0, mutedOffers: [], ...values };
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

        // Lock the untouched offer first. A competing manual edit leaves its claim intact
        const write = Effect.fn('DialogService.write')(function* (input: DialogInput, expected: number | null) {
            if (!isDefined(expected)) {
                return yield* save(input).pipe(Effect.asSome);
            }
            if (!isDefined(input.offerAt)) {
                return yield* replace(input, expected);
            }
            const key = and(claimKey(input, input.offerAt), isNotNull(gameOffer.draft), gt(gameOffer.startsAt, input.now));
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [claim] = yield* db.select({ id: gameOffer.communityId }).from(gameOffer).where(key).for('update');
                    if (!isDefined(claim)) {
                        return Option.none<typeof adminState.$inferSelect>();
                    }
                    const saved = yield* replace(input, expected);
                    if (Option.isSome(saved)) {
                        yield* db.update(gameOffer).set({ draft: null }).where(key);
                    }
                    return saved;
                })
            );
        });

        const load = Effect.fn('DialogService.load')(function* (tgUserId: bigint, now: Date, purpose: 'screen' | 'stale' = 'screen') {
            const [row] = yield* db
                .select()
                .from(adminState)
                .where(and(eq(adminState.tgUserId, tgUserId), gt(adminState.expiresAt, now)));

            if (purpose === 'screen' && isDefined(row) && !isDraft(row.draft)) {
                yield* Effect.logWarning('dialog_draft_invalid', { communityId: row.communityId, revision: row.revision });
            }

            return Option.fromNullishOr(row);
        });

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
            revision: number
        ) {
            const [row] = yield* db
                .update(adminState)
                .set({ awaiting: null, expiresAt: gone, revision: nextRevision })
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

        // Changing language ends a text prompt but the buttons on the original draft stay usable
        const stopAwaiting = Effect.fn('DialogService.stopAwaiting')(function* (tgUserId: bigint) {
            yield* db
                .update(adminState)
                .set({ awaiting: null })
                .where(and(eq(adminState.tgUserId, tgUserId), isNotNull(adminState.awaiting)));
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

        const mutedCommunities = Effect.fn('DialogService.mutedCommunities')(function* (tgUserId: bigint) {
            return yield* db
                .select({ id: community.id, name: community.name })
                .from(adminState)
                .innerJoin(community, sql`${community.id} = any(${adminState.mutedOffers})`)
                .where(eq(adminState.tgUserId, tgUserId))
                .orderBy(community.name, community.id);
        });

        const setOffers = Effect.fn('DialogService.setOffers')(function* (user: OfferUser, enabled: boolean) {
            const removed = sql`array_remove(${adminState.mutedOffers}, ${user.communityId}::uuid)`;
            yield* db
                .update(adminState)
                .set({ mutedOffers: enabled ? removed : sql`array_append(${removed}, ${user.communityId}::uuid)` })
                .where(eq(adminState.tgUserId, user.tgUserId));
        });

        // The caller’s community transaction holds the dialog lock through the claim
        const claimOffer = Effect.fn('DialogService.claimOffer')(function* (
            user: OfferUser,
            { startsAt, dueAt }: Pick<typeof gameOffer.$inferInsert, 'startsAt' | 'dueAt'>,
            draft: typeof DraftSchema.cases.new.Type
        ) {
            const kickoff = and(eq(gameOffer.communityId, user.communityId), eq(gameOffer.startsAt, startsAt));
            if ((yield* db.$count(gameOffer, kickoff)) > 0) {
                return false;
            }
            const [state] = yield* db.select().from(adminState).where(eq(adminState.tgUserId, user.tgUserId)).for('update');
            if (isDefined(state) && (busy(state, user.now) || state.mutedOffers.includes(user.communityId))) {
                return false;
            }
            const encoded = yield* encodeDraft(draft).pipe(Effect.orDie);
            const [claimed] = yield* db
                .insert(gameOffer)
                .values({ communityId: user.communityId, tgUserId: user.tgUserId, startsAt, dueAt, draft: encoded })
                .onConflictDoNothing()
                .returning({ startsAt: gameOffer.startsAt });
            return isDefined(claimed);
        });

        const restoreOffer = Effect.fn('DialogService.restoreOffer')(function* (
            user: OfferUser,
            startsAt: Date,
            draft: typeof DraftSchema.cases.new.Type
        ) {
            const encoded = yield* encodeDraft(draft).pipe(Effect.orDie);
            yield* db
                .update(gameOffer)
                .set({ draft: encoded })
                .where(and(claimKey(user, startsAt), isNull(gameOffer.draft), isNull(gameOffer.sessionId)));
        });

        const takeOffer = Effect.fn('DialogService.takeOffer')(function* (
            user: OfferUser,
            startsAt: Date,
            op: Parameters<typeof offerCallback.build>[2]
        ) {
            const key = and(claimKey(user, startsAt), isNotNull(gameOffer.draft));
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [offer] = yield* db.select({ draft: gameOffer.draft }).from(gameOffer).where(key).for('update');
                    if (!isDefined(offer)) {
                        return null;
                    }
                    const draft = Schema.decodeUnknownOption(DraftSchema.cases.new)(offer.draft);
                    if (Option.isNone(draft)) {
                        yield* Effect.logWarning('offer_draft_invalid', { communityId: user.communityId });
                        return null;
                    }
                    if (op !== 'mute' && startsAt <= user.now) {
                        return { draft: draft.value, expected: null };
                    }
                    if (op !== 'edit') {
                        yield* db.update(gameOffer).set({ draft: null }).where(key);
                    }
                    if (op === 'ok') {
                        return { draft: draft.value, expected: null };
                    }
                    const { tgUserId, communityId } = user;
                    yield* db.insert(adminState).values({ tgUserId, communityId, expiresAt: gone }).onConflictDoNothing();
                    if (op === 'mute') {
                        yield* setOffers(user, false);
                        return { draft: draft.value, expected: null };
                    }
                    const [state] = yield* db.select().from(adminState).where(eq(adminState.tgUserId, tgUserId)).for('update');
                    if (!isDefined(state)) {
                        return null;
                    }
                    return { draft: draft.value, expected: busy(state, user.now) ? null : state.revision };
                })
            );
        });

        return {
            write,
            load,
            takeAwaiting,
            consume,
            moveMessage,
            stopAwaiting,
            clear,
            claimOffer,
            restoreOffer,
            takeOffer,
            mutedCommunities,
            setOffers
        };
    })
}) {
    static readonly layer = Layer.effect(DialogService, DialogService.make);
}

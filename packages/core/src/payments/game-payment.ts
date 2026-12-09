import { isDefined } from '@rnw-community/shared';
import { gamePayment } from '@rondo/db/schema/finance.schema';
import { Db } from '@rondo/db/service/db.service';
import { and, eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { recordAudit } from '../audit/record-audit';

import type { PaymentMethod, PaymentRow, PaymentTarget } from './payment.model';

const selection = {
    id: gamePayment.id,
    personId: gamePayment.personId,
    method: gamePayment.method,
    status: gamePayment.status,
    amountCents: gamePayment.amountCents,
    confirmedAt: gamePayment.confirmedAt
};

const ofGame = (sessionId: string) => eq(gamePayment.sessionId, sessionId);

const ofPlayer = (target: PaymentTarget) => and(ofGame(target.sessionId), eq(gamePayment.personId, target.personId));

const auditOf = (target: PaymentTarget, action: string, row: PaymentRow) =>
    recordAudit({
        communityId: target.communityId,
        actorPersonId: target.actorPersonId,
        action,
        entityType: 'game_payment',
        entityId: row.id,
        diff: {
            sessionId: target.sessionId,
            personId: target.personId,
            method: row.method,
            status: row.status,
            amountCents: row.amountCents
        }
    });

export const paymentsOf = Effect.fn('Core.paymentsOf')(function* (sessionId: string) {
    const db = yield* Db;

    return yield* db.select(selection).from(gamePayment).where(ofGame(sessionId));
});

const paymentOf = Effect.fn('Core.paymentOf')(function* (target: PaymentTarget) {
    const db = yield* Db;
    const [row] = yield* db.select(selection).from(gamePayment).where(ofPlayer(target));

    return row;
});

export const claimPayment = Effect.fn('Core.claimPayment')(function* (
    target: PaymentTarget,
    claim: { readonly method: PaymentMethod; readonly amountCents: number | null }
) {
    const db = yield* Db;
    const now = yield* DateTime.nowAsDate;
    const [claimed] = yield* db
        .insert(gamePayment)
        .values({
            communityId: target.communityId,
            sessionId: target.sessionId,
            personId: target.personId,
            method: claim.method,
            status: 'claimed',
            amountCents: claim.amountCents,
            recordedBy: target.actorPersonId
        })
        .onConflictDoUpdate({
            target: [gamePayment.sessionId, gamePayment.personId],
            set: { method: claim.method, amountCents: claim.amountCents, recordedBy: target.actorPersonId, updatedAt: now },
            setWhere: eq(gamePayment.status, 'claimed')
        })
        .returning(selection);

    if (isDefined(claimed)) {
        yield* auditOf(target, 'payment_claimed', claimed);

        return claimed;
    }

    return yield* paymentOf(target);
});

export const withdrawClaim = Effect.fn('Core.withdrawClaim')(function* (target: PaymentTarget) {
    const db = yield* Db;
    const [withdrawn] = yield* db
        .delete(gamePayment)
        .where(and(ofPlayer(target), eq(gamePayment.status, 'claimed')))
        .returning(selection);

    if (isDefined(withdrawn)) {
        yield* auditOf(target, 'payment_withdrawn', withdrawn);

        return 'withdrawn' as const;
    }

    return (yield* paymentOf(target))?.status === 'confirmed' ? ('confirmed' as const) : ('none' as const);
});

export const confirmPayment = Effect.fn('Core.confirmPayment')(function* (target: PaymentTarget) {
    const db = yield* Db;
    const now = yield* DateTime.nowAsDate;
    const [confirmed] = yield* db
        .update(gamePayment)
        .set({ status: 'confirmed', confirmedBy: target.actorPersonId, confirmedAt: now })
        .where(and(ofPlayer(target), eq(gamePayment.status, 'claimed')))
        .returning(selection);

    if (isDefined(confirmed)) {
        yield* auditOf(target, 'payment_confirmed', confirmed);
    }

    return isDefined(confirmed);
});

export const markCash = Effect.fn('Core.markCash')(function* (target: PaymentTarget, amountCents: number | null) {
    const db = yield* Db;
    const now = yield* DateTime.nowAsDate;
    const values = {
        method: 'cash' as const,
        status: 'confirmed' as const,
        amountCents,
        recordedBy: target.actorPersonId,
        confirmedBy: target.actorPersonId,
        confirmedAt: now
    };
    const [marked] = yield* db
        .insert(gamePayment)
        .values({ communityId: target.communityId, sessionId: target.sessionId, personId: target.personId, ...values })
        .onConflictDoUpdate({
            target: [gamePayment.sessionId, gamePayment.personId],
            set: { ...values, updatedAt: now },
            setWhere: eq(gamePayment.status, 'claimed')
        })
        .returning(selection);

    if (isDefined(marked)) {
        yield* auditOf(target, 'payment_cash', marked);
    }

    return isDefined(marked);
});

export const clearPayment = Effect.fn('Core.clearPayment')(function* (target: PaymentTarget) {
    const db = yield* Db;
    const [cleared] = yield* db.delete(gamePayment).where(ofPlayer(target)).returning(selection);

    if (isDefined(cleared)) {
        yield* auditOf(target, 'payment_cleared', cleared);
    }
});

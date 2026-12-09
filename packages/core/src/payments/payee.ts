import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { payee, priceRule } from '@rondo/db/schema/finance.schema';
import { Db } from '@rondo/db/service/db.service';
import { eq } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { recordAudit } from '../audit/record-audit';

import type { Payee, PayeeChange } from './payment.model';

export const noPayee: Payee = { recipientName: null, iban: null, bic: null, cardHolder: null, cardNumber: null };

export const hasSepa = (details: Payee): boolean => isNotEmptyString(details.recipientName) && isNotEmptyString(details.iban);

export const hasCard = (details: Payee): boolean => isNotEmptyString(details.cardHolder) && isNotEmptyString(details.cardNumber);

export const payeeOf = Effect.fn('Core.payeeOf')(function* (communityId: string) {
    const db = yield* Db;
    const [row] = yield* db.select().from(payee).where(eq(payee.communityId, communityId));

    return Option.fromNullishOr(row).pipe(
        Option.map((found): Payee => ({
            recipientName: found.recipientName,
            iban: found.iban,
            bic: found.bic,
            cardHolder: found.cardHolder,
            cardNumber: found.cardNumber
        }))
    );
});

export const paymentsEnabled = Effect.fn('Core.paymentsEnabled')(function* (communityId: string) {
    const db = yield* Db;
    const [details] = yield* db.select({ communityId: payee.communityId }).from(payee).where(eq(payee.communityId, communityId)).limit(1);

    if (isDefined(details)) {
        return true;
    }

    const rules = yield* db.select({ id: priceRule.id }).from(priceRule).where(eq(priceRule.communityId, communityId)).limit(1);

    return isNotEmptyArray(rules);
});

const columnsOf = (change: PayeeChange) => {
    switch (change.field) {
        case 'recipientName': {
            return { recipientName: change.value };
        }
        case 'iban': {
            return { iban: change.value };
        }
        case 'bic': {
            return { bic: change.value };
        }
        case 'card': {
            return { cardHolder: change.value?.holder ?? null, cardNumber: change.value?.number ?? null };
        }
        default: {
            return {};
        }
    }
};

// The log says which field changed, never its value
export const savePayeeField = Effect.fn('Core.savePayeeField')(function* (input: {
    readonly communityId: string;
    readonly actorPersonId: string | null;
    readonly change: PayeeChange;
}) {
    const db = yield* Db;
    const now = yield* DateTime.nowAsDate;
    const columns = { ...columnsOf(input.change), updatedBy: input.actorPersonId };

    yield* db
        .insert(payee)
        .values({ communityId: input.communityId, ...columns })
        .onConflictDoUpdate({ target: payee.communityId, set: { ...columns, updatedAt: now } })
        .pipe(
            // The driver's error carries the query parameters, which here are an IBAN or a card
            Effect.catchCause(cause =>
                Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause) : Effect.die(new Error('payee write failed'))
            )
        );
    yield* recordAudit({
        communityId: input.communityId,
        actorPersonId: input.actorPersonId,
        action: 'payee_changed',
        entityType: 'payee',
        entityId: input.communityId,
        diff: { field: input.change.field, removed: !isDefined(input.change.value) }
    });
});

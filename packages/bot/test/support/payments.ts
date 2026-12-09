import { isDefined } from '@rnw-community/shared';
import { payee, priceRule } from '@rondo/db/schema/finance.schema';
import { Db } from '@rondo/db/service/db.service';
import * as Effect from 'effect/Effect';

export const fakeIban = 'AT611904300234573201';
export const fakeCard = '4111111111111111';

export const seedPayments = Effect.fn('test.seedPayments')(function* (
    communityId: string,
    options: { readonly payee?: boolean; readonly card?: boolean; readonly venueId?: string } = {}
) {
    const db = yield* Db;
    const valid = '[2026-01-01,)';

    yield* db.insert(priceRule).values([
        { communityId, scope: 'community', appliesTo: 'field', amountCents: 1000, valid },
        { communityId, scope: 'community', appliesTo: 'gk', amountCents: 500, valid },
        ...(isDefined(options.venueId)
            ? [
                  {
                      communityId,
                      scope: 'venue' as const,
                      scopeId: options.venueId,
                      appliesTo: 'field' as const,
                      amountCents: 1200,
                      valid
                  }
              ]
            : [])
    ]);

    if (options.payee === true || options.card === true) {
        yield* db.insert(payee).values({
            communityId,
            ...(options.payee === true ? { recipientName: 'Max Mustermann', iban: fakeIban, bic: 'BKAUATWW' } : {}),
            ...(options.card === true ? { cardHolder: 'Test Holder', cardNumber: fakeCard } : {})
        });
    }
});

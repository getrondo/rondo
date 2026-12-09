import { claimPayment, withdrawClaim } from '@rondo/core/payments/game-payment';
import { hasCard, hasSepa } from '@rondo/core/payments/payee';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { menuText } from '../menu-text';

import type { PayableLookup, Payer } from './payer.interface';
import type { SessionView } from '@rondo/core/sessions/session.model';

export const claim = Effect.fn('Bot.claimPayment')(function* (payer: Payer, found: PayableLookup, method: 'sepa' | 'ua_card') {
    const { game, row } = found;
    const isOffered = method === 'sepa' ? hasSepa(found.payee) : hasCard(found.payee);

    if (!isOffered) {
        return Option.none<string>();
    }

    const stored = yield* claimPayment(
        { communityId: game.communityId, sessionId: game.id, personId: payer.personId, actorPersonId: payer.personId },
        { method, amountCents: row.dueCents }
    );

    return Option.some(menuText(payer.locale, stored?.status === 'confirmed' ? 'payAlreadyConfirmed' : 'payClaimToast'));
});

export const withdraw = Effect.fn('Bot.withdrawPayment')(function* (payer: Payer, game: SessionView) {
    const outcome = yield* withdrawClaim({
        communityId: game.communityId,
        sessionId: game.id,
        personId: payer.personId,
        actorPersonId: payer.personId
    });

    if (outcome === 'withdrawn') {
        return Option.some(menuText(payer.locale, 'payUndoToast'));
    }

    return outcome === 'confirmed' ? Option.some(menuText(payer.locale, 'payAlreadyConfirmed')) : Option.none<string>();
});

import { paymentsEnabled } from '@rondo/core/payments/payee';
import { boardOf, isPayableGame } from '@rondo/core/payments/payment-board';
import * as Effect from 'effect/Effect';

import { toShortId } from '../../utils/to-short-id.util';
import { menuText } from '../menu-text';

import type { MenuUser } from '../screen.interface';
import type { SessionView } from '@rondo/core/sessions/session.model';

export const payRowsOf = Effect.fn('Bot.payRowsOf')(function* (user: MenuUser, game: SessionView) {
    if (!(yield* paymentsEnabled(user.communityId)) || !isPayableGame(game)) {
        return [];
    }

    const { totals } = yield* boardOf(game.id);
    const text = menuText(user.locale, 'payGameButton', { paid: String(totals.paid), expected: String(totals.expected) });

    return totals.expected > 0 ? [[{ text, callback_data: `f:b:${toShortId(game.id)}:0` }]] : [];
});

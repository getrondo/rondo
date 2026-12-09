import { paymentsEnabled } from '@rondo/core/payments/payee';
import { isPayableGame } from '@rondo/core/payments/payment-board';
import * as Effect from 'effect/Effect';

import { toShortId } from '../../utils/to-short-id.util';
import { menuText } from '../menu-text';

import type { MenuButton, MenuUser } from '../screen.interface';
import type { SessionView } from '@rondo/core/sessions/session.model';

export const payRowsOf = Effect.fn('Bot.payRowsOf')(function* (user: MenuUser, game: SessionView, playerCount: number) {
    const isShown = (yield* paymentsEnabled(user.communityId)) && isPayableGame(game) && playerCount > 0;
    const button: MenuButton = { text: menuText(user.locale, 'payButton'), callback_data: `f:b:${toShortId(game.id)}:0` };

    return isShown ? [[button]] : [];
});

import { epcPayload, sepaReference } from '@rondo/core/payments/sepa-reference';
import * as Effect from 'effect/Effect';

import { sendPrivatePhoto } from '../../context/private-chat';
import { menuText } from '../menu-text';
import { clearKeyboard, showScreen } from '../show-screen';

import { paySepaScreen } from './payer.screens';
import { sepaQrPng } from './sepa-qr';

import type { PayableLookup, Payer } from './payer.interface';

export const sendQr = Effect.fn('Bot.sendPayQr')(function* (payer: Payer, messageId: number, found: PayableLookup) {
    const { game, row, payee } = found;
    const reference = sepaReference(game.localDate, payer.displayName);
    const png = yield* sepaQrPng(
        epcPayload({
            name: payee.recipientName ?? '',
            iban: payee.iban ?? '',
            bic: payee.bic,
            amountCents: row.dueCents,
            reference
        })
    );
    yield* clearKeyboard(payer.chatId, messageId);
    yield* sendPrivatePhoto(payer.chatId, png, menuText(payer.locale, 'payQrCaption'));
    yield* showScreen(payer.chatId, null, paySepaScreen(payer, game, row, payee));
});

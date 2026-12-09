import { isDefined, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { formatSessionLabel } from '@rondo/core/i18n/messages';
import { hasCard, hasSepa } from '@rondo/core/payments/payee';
import { formatCard, formatIban } from '@rondo/core/payments/payee-validation';
import { sepaReference } from '@rondo/core/payments/sepa-reference';
import { escapeHtml } from '@rondo/telegram/format/html';

import { buttonBudget } from '../../utils/button-budget.util';
import { fitLabel } from '../../utils/fit-label.util';
import { toShortId } from '../../utils/to-short-id.util';
import { menuText } from '../menu-text';

import { payData } from './pay-callback';
import { euro, methodText, statusIcon } from './pay-format';

import type { Screen } from '../screen.interface';
import type { Payer } from './payer.interface';
import type { Locale } from '@rondo/core/i18n/locale';
import type { BoardRow, PayableGame, Payee } from '@rondo/core/payments/payment.model';
import type { SessionView } from '@rondo/core/sessions/session.model';

export const payListScreen = (locale: Locale, games: readonly PayableGame[]): Screen => ({
    text: isEmptyArray(games) ? menuText(locale, 'payNothing') : `${menuText(locale, 'payTitle')}\n${menuText(locale, 'payPick')}`,
    keyboard: games.map(({ game, row }) => [
        {
            text: fitLabel(
                `${statusIcon(row.payment)} ${formatSessionLabel(locale, { localDate: game.localDate, localTime: game.localTime })} · ${euro(row.dueCents)}`,
                buttonBudget(1)
            ),
            callback_data: payData('o', toShortId(game.id))
        }
    ])
});

const dueLine = (locale: Locale, row: BoardRow): string => {
    if (!isDefined(row.dueCents)) {
        return menuText(locale, 'payDueUnknown');
    }

    return menuText(locale, row.payer.role === 'gk' ? 'payDueGk' : 'payDue', { amount: euro(row.dueCents) });
};

const backToList = (locale: Locale) => [{ text: menuText(locale, 'payBackToList'), callback_data: payData('l') }];

const titleOf = (locale: Locale, game: SessionView): string =>
    menuText(locale, 'payGameTitle', { label: escapeHtml(formatSessionLabel(locale, game)) });

export const payGameScreen = (payer: Payer, game: SessionView, row: BoardRow, payee: Payee): Screen => {
    const { locale } = payer;
    const id = toShortId(game.id);
    const header = [titleOf(locale, game), '', dueLine(locale, row), ''];
    const { payment } = row;

    if (isDefined(payment) && payment.status === 'claimed') {
        return {
            text: [...header, menuText(locale, 'payClaimed', { method: methodText(locale, payment.method) })].join('\n'),
            keyboard: [[{ text: menuText(locale, 'payUndoButton'), callback_data: payData('x', id) }], backToList(locale)]
        };
    }

    if (isDefined(payment) && payment.status === 'confirmed') {
        return {
            text: [...header, menuText(locale, payment.method === 'cash' ? 'payConfirmedCash' : 'payConfirmed')].join('\n'),
            keyboard: [backToList(locale)]
        };
    }

    const methods = [
        ...(hasSepa(payee) ? [[{ text: menuText(locale, 'paySepaButton'), callback_data: payData('s', id) }]] : []),
        ...(hasCard(payee) ? [[{ text: menuText(locale, 'payCardButton'), callback_data: payData('u', id) }]] : [])
    ];

    return {
        text: [...header, menuText(locale, isEmptyArray(methods) ? 'payCashOnly' : 'payHow')].join('\n'),
        keyboard: [...methods, backToList(locale)]
    };
};

export const paySepaScreen = (payer: Payer, game: SessionView, row: BoardRow, payee: Payee): Screen => {
    const { locale } = payer;
    const id = toShortId(game.id);
    const reference = sepaReference(game.localDate, payer.displayName);
    const amount = isDefined(row.dueCents) ? (row.dueCents / 100).toFixed(2) : null;

    return {
        text: [
            menuText(locale, 'paySepaTitle'),
            '',
            menuText(locale, 'payRecipient', { name: escapeHtml(payee.recipientName ?? '') }),
            menuText(locale, 'payIban', { iban: escapeHtml(formatIban(payee.iban ?? '')) }),
            ...(isNotEmptyString(payee.bic) ? [menuText(locale, 'payBic', { bic: escapeHtml(payee.bic) })] : []),
            ...(isDefined(amount) ? [menuText(locale, 'payAmount', { amount })] : []),
            menuText(locale, 'payReference', { reference: escapeHtml(reference) }),
            '',
            menuText(locale, 'payInstant'),
            menuText(locale, 'payCopyHint')
        ].join('\n'),
        keyboard: [
            [{ text: menuText(locale, 'payClaimButton'), callback_data: payData('c', id, 's') }],
            [{ text: menuText(locale, 'payQrButton'), callback_data: payData('q', id) }],
            [{ text: menuText(locale, 'back'), callback_data: payData('o', id) }]
        ]
    };
};

export const payCardScreen = (payer: Payer, game: SessionView, row: BoardRow, payee: Payee): Screen => {
    const { locale } = payer;
    const id = toShortId(game.id);

    return {
        text: [
            menuText(locale, 'payCardTitle'),
            '',
            menuText(locale, 'payCardNumber', { number: escapeHtml(formatCard(payee.cardNumber ?? '')) }),
            menuText(locale, 'payCardHolder', { name: escapeHtml(payee.cardHolder ?? '') }),
            ...(isDefined(row.dueCents) ? [menuText(locale, 'payCardAmount', { amount: euro(row.dueCents) })] : [])
        ].join('\n'),
        keyboard: [
            [{ text: menuText(locale, 'payClaimButton'), callback_data: payData('c', id, 'u') }],
            [{ text: menuText(locale, 'back'), callback_data: payData('o', id) }]
        ]
    };
};

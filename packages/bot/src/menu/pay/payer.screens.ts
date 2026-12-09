import { isDefined, isEmptyArray } from '@rnw-community/shared';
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
import { euro, statusIcon } from './pay-format';

import type { Screen } from '../screen.interface';
import type { PayableLookup, Payer } from './payer.interface';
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

const titleOf = (locale: Locale, game: SessionView): string =>
    menuText(locale, 'payGameTitle', { label: escapeHtml(formatSessionLabel(locale, game)) });

const detailLines = (payer: Payer, game: SessionView, payee: Payee): string[] => {
    const { locale } = payer;

    return [
        menuText(locale, 'paySepaTitle'),
        menuText(locale, 'payRecipient', { name: escapeHtml(payee.recipientName ?? '') }),
        menuText(locale, 'payIban', { iban: escapeHtml(formatIban(payee.iban ?? '')) }),
        menuText(locale, 'payReference', { reference: escapeHtml(sepaReference(game.localDate, payer.displayName)) }),
        menuText(locale, 'payInstant')
    ];
};

const offersOf = (locale: Locale, payee: Payee, isAlone: boolean): string[] => [
    ...(hasCard(payee)
        ? [
              menuText(locale, isAlone ? 'payCardAlone' : 'payCardLine', {
                  number: escapeHtml(formatCard(payee.cardNumber ?? '')),
                  name: escapeHtml(payee.cardHolder ?? '')
              })
          ]
        : []),
    menuText(locale, hasCard(payee) || !isAlone ? 'payCashLine' : 'payCashAlone')
];

export const payGameScreen = (payer: Payer, { game, row, payee }: PayableLookup, hasList: boolean): Screen => {
    const { locale } = payer;
    const id = toShortId(game.id);
    const back = hasList ? [[{ text: menuText(locale, 'payBackToList'), callback_data: payData('l') }]] : [];
    const title = titleOf(locale, game);
    const status = row.payment?.status;

    if (status === 'confirmed') {
        return { text: [title, menuText(locale, 'payConfirmed')].join('\n'), keyboard: back };
    }

    const isSepa = hasSepa(payee);
    const head = [title, dueLine(locale, row), '', ...(isSepa ? [...detailLines(payer, game, payee), ''] : [])];

    if (status === 'claimed') {
        return {
            text: [...head, menuText(locale, 'payClaimed')].join('\n'),
            keyboard: [[{ text: menuText(locale, 'payUndoButton'), callback_data: payData('x', id) }], ...back]
        };
    }

    return {
        text: [...head, ...offersOf(locale, payee, !isSepa)].join('\n'),
        keyboard: [[{ text: menuText(locale, 'payClaimButton'), callback_data: payData('c', id) }], ...back]
    };
};

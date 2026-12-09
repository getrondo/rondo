import { isDefined, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { noPayee, payeeOf } from '@rondo/core/payments/payee';
import { formatCard, formatIban, maskCard } from '@rondo/core/payments/payee-validation';
import { escapeHtml } from '@rondo/telegram/format/html';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { navRow } from '../games.screen';
import { menuText, type MenuKey } from '../menu-text';

import type { MenuUser, Screen } from '../screen.interface';
import type { Locale } from '@rondo/core/i18n/locale';
import type { Payee } from '@rondo/core/payments/payment.model';

const linesOf = (locale: Locale, payee: Payee, canEdit: boolean): string[] => [
    ...(isNotEmptyString(payee.recipientName) ? [menuText(locale, 'payRecipient', { name: escapeHtml(payee.recipientName) })] : []),
    ...(isNotEmptyString(payee.iban) ? [menuText(locale, 'payIban', { iban: escapeHtml(formatIban(payee.iban)) })] : []),
    ...(isNotEmptyString(payee.bic) ? [menuText(locale, 'payBic', { bic: escapeHtml(payee.bic) })] : []),
    ...(isNotEmptyString(payee.cardNumber)
        ? [
              menuText(locale, 'payeeCardLine', {
                  number: canEdit ? formatCard(payee.cardNumber) : maskCard(payee.cardNumber),
                  name: escapeHtml(payee.cardHolder ?? '')
              })
          ]
        : [])
];

const editRows = (locale: Locale, payee: Payee) => {
    const button = (key: MenuKey, data: string) => ({ text: menuText(locale, key), callback_data: data });

    return [
        [button('payeeEditName', 'f:e:n'), button('payeeEditIban', 'f:e:i')],
        [button('payeeEditBic', 'f:e:b'), button('payeeEditCard', 'f:e:c')],
        ...(isNotEmptyString(payee.bic) ? [[button('payeeRemoveBic', 'f:d:b')]] : []),
        ...(isNotEmptyString(payee.cardNumber) ? [[button('payeeRemoveCard', 'f:d:c')]] : [])
    ];
};

export const payeeScreen = Effect.fn('Bot.payeeScreen')(function* (user: MenuUser, canEdit: boolean, notice: MenuKey | null) {
    const { locale } = user;
    const found = yield* payeeOf(user.communityId);
    const payee = Option.getOrElse(found, () => noPayee);
    const lines = linesOf(locale, payee, canEdit);

    return {
        text: [
            ...(isDefined(notice) ? [menuText(locale, notice), ''] : []),
            menuText(locale, 'payeeTitle'),
            '',
            ...(isEmptyArray(lines) ? [menuText(locale, 'payeeEmpty')] : lines),
            ...(canEdit ? [] : ['', menuText(locale, 'payeeOnlyApprover')])
        ].join('\n'),
        keyboard: [...(canEdit ? editRows(locale, payee) : []), navRow(locale, 'f:h')]
    } satisfies Screen;
});

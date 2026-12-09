import { isDefined } from '@rnw-community/shared';

import { menuText } from '../menu-text';

import type { Locale } from '@rondo/core/i18n/locale';
import type { PaymentMethod, PaymentRow } from '@rondo/core/payments/payment.model';

export const euro = (cents: number | null): string => {
    if (!isDefined(cents)) {
        return '—';
    }

    return cents % 100 === 0 ? `${cents / 100} €` : `${(cents / 100).toFixed(2).replace('.', ',')} €`;
};

export const statusIcon = (payment: PaymentRow | null): string => {
    if (!isDefined(payment)) {
        return '⬜';
    }

    if (payment.status === 'claimed') {
        return '⏳';
    }

    return payment.method === 'cash' ? '💵' : '✅';
};

export const methodText = (locale: Locale, method: PaymentMethod): string => {
    switch (method) {
        case 'sepa': {
            return menuText(locale, 'paySepaShort');
        }
        case 'ua_card': {
            return menuText(locale, 'payCardShort');
        }
        case 'cash': {
            return menuText(locale, 'payCashShort');
        }
        default: {
            return menuText(locale, 'payCashShort');
        }
    }
};

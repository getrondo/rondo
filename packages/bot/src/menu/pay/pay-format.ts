import { isDefined } from '@rnw-community/shared';

import type { PaymentRow } from '@rondo/core/payments/payment.model';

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

    return payment.status === 'claimed' ? '⏳' : '✅';
};

import type { Locale } from '@rondo/core/i18n/locale';
import type { BoardRow, Payee } from '@rondo/core/payments/payment.model';
import type { SessionView } from '@rondo/core/sessions/session.model';

export interface Payer {
    readonly tgUserId: bigint;
    readonly chatId: number;
    readonly personId: string;
    readonly locale: Locale;
    readonly now: Date;
    readonly displayName: string;
}

export interface PayableLookup {
    readonly game: SessionView;
    readonly row: BoardRow;
    readonly payee: Payee;
}

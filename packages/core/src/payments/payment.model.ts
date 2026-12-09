import type { SessionView } from '../sessions/session.model';

export type PaymentMethod = 'sepa' | 'ua_card' | 'cash';

type PaymentStatus = 'claimed' | 'confirmed';

export interface Payee {
    readonly recipientName: string | null;
    readonly iban: string | null;
    readonly bic: string | null;
    readonly cardHolder: string | null;
    readonly cardNumber: string | null;
}

export type PayeeChange =
    | { readonly field: 'recipientName' | 'iban' | 'bic'; readonly value: string | null }
    | { readonly field: 'card'; readonly value: { readonly number: string; readonly holder: string } | null };

export interface GamePrices {
    readonly field: number | null;
    readonly gk: number | null;
    readonly guest: number | null;
}

export interface ExpectedPayer {
    readonly personId: string;
    readonly displayName: string;
    readonly role: 'field' | 'gk';
    readonly isGuest: boolean;
    readonly hostId: string | null;
}

export interface PaymentRow {
    readonly id: string;
    readonly personId: string;
    readonly method: PaymentMethod;
    readonly status: PaymentStatus;
    readonly amountCents: number | null;
    readonly confirmedAt: Date | null;
}

export interface BoardRow {
    readonly payer: ExpectedPayer;
    readonly isExpected: boolean;
    readonly dueCents: number | null;
    readonly payment: PaymentRow | null;
}

export interface Board {
    readonly prices: GamePrices;
    readonly rows: readonly BoardRow[];
    readonly totals: { readonly expected: number; readonly claimed: number; readonly confirmed: number };
}

export interface PaymentTarget {
    readonly communityId: string;
    readonly sessionId: string;
    readonly personId: string;
    readonly actorPersonId: string | null;
}

export interface PayableGame {
    readonly game: SessionView;
    readonly row: BoardRow;
}

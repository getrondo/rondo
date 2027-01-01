import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';

// Zero is a draw. A result without a score is always final
export type RecordedMatchType =
    | (RecordedMatchInterface & { readonly winner?: never })
    | (Omit<RecordedMatchInterface, 'score' | 'isFinal'> & { readonly score: null; readonly winner: number; readonly isFinal: true });

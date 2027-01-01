import type { PairType } from '@rondo/board';
export type PanelType =
    | { readonly kind: 'idle'; readonly recorded: { readonly teams: PairType; readonly score: PairType } | null }
    | { readonly kind: 'scorer'; readonly goalId: string; readonly team: number; readonly isEverybody: boolean }
    | { readonly kind: 'assist'; readonly goalId: string; readonly team: number; readonly scorerId: string }
    | { readonly kind: 'leaves' }
    | { readonly kind: 'pairs' };

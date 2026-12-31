import type { PairType } from './pair.type.ts';

export type NextTeamsType =
    | { readonly kind: 'pair'; readonly teams: PairType }
    // The rule cannot say who leaves, so the players do
    | { readonly kind: 'ask' }
    | { readonly kind: 'play_on' };

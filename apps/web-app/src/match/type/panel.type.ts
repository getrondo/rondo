import type { PairType } from '@rondo/board';
import type { EntryIdType, PersonIdType } from '@rondo/contracts';
export type PanelType =
    | { readonly kind: 'idle'; readonly recorded: { readonly teams: PairType; readonly score: PairType } | null }
    | {
          readonly kind: 'scorer';
          readonly goalId: EntryIdType;
          readonly isNewMatch: boolean;
          readonly team: number;
          readonly isEverybody: boolean;
      }
    | {
          readonly kind: 'assist';
          readonly goalId: EntryIdType;
          readonly isNewMatch: boolean;
          readonly team: number;
          readonly scorerId: PersonIdType;
      }
    | { readonly kind: 'leaves' }
    | { readonly kind: 'pairs' };

import type { SolverPlayerInterface } from './solver-player.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface SolverInputInterface {
    readonly players: readonly SolverPlayerInterface[];
    readonly teamCount: number;
    readonly locks: ReadonlyMap<PersonIdType, number>;
    readonly habits: ReadonlyMap<string, number>;
    readonly recent: ReadonlyMap<string, number>;
    // The team of each player's home colour, where one an admin fixed goes first
    readonly homes?: ReadonlyMap<PersonIdType, { readonly team: number; readonly isFixed: boolean }>;
    readonly anchor?: readonly (readonly PersonIdType[])[];
    readonly proposals?: number;
}

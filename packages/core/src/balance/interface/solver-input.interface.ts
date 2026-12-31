import type { SolverPlayerInterface } from './solver-player.interface.ts';

export interface SolverInputInterface {
    readonly players: readonly SolverPlayerInterface[];
    readonly teamCount: number;
    readonly locks: ReadonlyMap<string, number>;
    readonly habits: ReadonlyMap<string, number>;
    readonly recent: ReadonlyMap<string, number>;
    // The team of each player's home colour, where one an admin fixed goes first
    readonly homes?: ReadonlyMap<string, { readonly team: number; readonly isFixed: boolean }>;
    readonly anchor?: readonly (readonly string[])[];
    readonly proposals?: number;
}

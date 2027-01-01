import type { WeightsInterface } from './weights.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface SolverModelInterface {
    readonly size: number;
    readonly teamCount: number;
    readonly ids: readonly PersonIdType[];
    readonly strength: readonly number[];
    readonly variance: readonly number[];
    readonly shortScore: readonly number[];
    readonly isGk: readonly boolean[];
    readonly roles: readonly (readonly number[])[];
    readonly roleCount: number;
    readonly locked: readonly (number | null)[];
    readonly anchor: readonly (number | null)[];
    // What a player costs in each team: leaving the team he was placed in, or a team of another colour than his
    readonly seat: Float64Array;
    readonly pair: Float64Array;
    readonly gkTotal: number;
    readonly meanStrength: number;
    readonly weights: WeightsInterface;
}

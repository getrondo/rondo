import type { SolverModelInterface } from './solver-model.interface.ts';

export interface SolverStateInterface {
    readonly model: SolverModelInterface;
    readonly team: number[];
    readonly sizes: number[];
    readonly totals: number[];
    readonly variances: number[];
    readonly shorts: number[];
    readonly gks: number[];
    readonly roleCounts: number[];
    readonly link: Float64Array;
}

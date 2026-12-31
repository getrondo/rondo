export interface SolverPlayerInterface {
    readonly id: string;
    readonly strength: number;
    readonly uncertainty: number;
    readonly isGk: boolean;
    readonly roles: readonly string[];
    readonly hostId: string | null;
    readonly shortScore: number;
}

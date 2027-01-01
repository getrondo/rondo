import type { PersonIdType } from '@rondo/contracts';
export interface SolverPlayerInterface {
    readonly id: PersonIdType;
    readonly strength: number;
    readonly uncertainty: number;
    readonly isGk: boolean;
    readonly roles: readonly string[];
    readonly hostId: PersonIdType | null;
    readonly shortScore: number;
}

import type { PersonIdType } from '@rondo/contracts';
export interface TeamPlacementInterface {
    readonly personId: PersonIdType;
    readonly name: string;
    readonly badge: string;
    readonly team: number;
}

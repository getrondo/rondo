import type { PersonIdType } from '@rondo/contracts';
export interface PersonSetInterface {
    readonly personIds: readonly PersonIdType[];
    readonly games: number;
    readonly score: number;
    readonly margin: number;
}

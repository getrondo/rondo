import type { AffinityInterface } from './affinity.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface ColourContextInterface {
    readonly colours: readonly string[];
    readonly affinities: ReadonlyMap<PersonIdType, AffinityInterface>;
}

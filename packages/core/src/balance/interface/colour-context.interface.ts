import type { AffinityInterface } from './affinity.interface.ts';

export interface ColourContextInterface {
    readonly colours: readonly string[];
    readonly affinities: ReadonlyMap<string, AffinityInterface>;
}

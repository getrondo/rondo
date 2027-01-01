import type { BadgeColourEnum } from '@rondo/contracts';

export interface AffinityInterface {
    readonly shares: ReadonlyMap<string, number>;
    readonly home: string | null;
    readonly fixed: BadgeColourEnum | null;
}

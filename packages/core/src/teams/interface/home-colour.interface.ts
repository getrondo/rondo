import type { LineupRow } from './solver.interface';
import type { BadgeColourEnum } from '@rondo/contracts';

export interface ColouredRow extends LineupRow {
    readonly colour: `${BadgeColourEnum}` | null;
}

export interface Affinity {
    readonly shares: ReadonlyMap<string, number>;
    readonly home: `${BadgeColourEnum}` | null;
    readonly fixed: `${BadgeColourEnum}` | null;
}

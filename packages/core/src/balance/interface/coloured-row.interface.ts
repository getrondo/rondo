import type { LineupRowInterface } from './lineup-row.interface.ts';
import type { BadgeColourEnum } from '@rondo/contracts';

export interface ColouredRowInterface extends LineupRowInterface {
    readonly colour: `${BadgeColourEnum}` | null;
}

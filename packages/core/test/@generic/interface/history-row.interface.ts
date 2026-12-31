import type { LineupRowInterface } from '../../../src/balance/interface/lineup-row.interface.ts';

export interface HistoryRowInterface extends LineupRowInterface {
    readonly strength?: number;
    readonly isGk?: boolean;
}

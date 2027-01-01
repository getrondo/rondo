import type { TeamsBaseInterface } from './teams-base.interface.ts';
export interface TeamsTapInterface extends TeamsBaseInterface {
    readonly op: string;
    readonly args: readonly string[];
}

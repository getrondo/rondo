import type { PlannedDeliveryInterface } from './planned-delivery.interface.ts';
import type { PostTeamInterface } from './post-team.interface.ts';

export interface LineupPlanInterface {
    readonly version: number;
    readonly teams: readonly PostTeamInterface[];
    readonly deliveries: readonly PlannedDeliveryInterface[];
    readonly diff: readonly string[];
    readonly isUpdate: boolean;
    readonly isRosterProtected: boolean;
    readonly clearsResult: boolean;
    readonly fingerprint: string;
}

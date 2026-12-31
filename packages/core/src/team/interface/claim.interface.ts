import type { PlannedDeliveryInterface } from './planned-delivery.interface.ts';

export interface ClaimInterface {
    readonly delivery: PlannedDeliveryInterface;
    readonly token: string;
}

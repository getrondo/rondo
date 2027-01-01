import type { ActionFailureSchema } from '@rondo/contracts';
import type { LineupDeliveryStatusEnum } from '@rondo/db';

type DeliveryStatus =
    | LineupDeliveryStatusEnum.SENT
    | 'edited'
    | 'unchanged'
    | LineupDeliveryStatusEnum.REFUSED
    | LineupDeliveryStatusEnum.UNCERTAIN
    | 'busy';

export interface DeliveryOutcomeInterface {
    readonly chatId: bigint;
    readonly title: string | null;
    readonly status: DeliveryStatus;
    readonly failure: typeof ActionFailureSchema.Type | null;
    readonly isEdit: boolean;
}

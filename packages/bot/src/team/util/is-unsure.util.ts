import { LineupDeliveryStatusEnum } from '@rondo/db';

import type { PlannedDeliveryInterface } from '@rondo/core';

export const isUnsure = (delivery: PlannedDeliveryInterface): boolean =>
    delivery.stored === LineupDeliveryStatusEnum.CLAIMED || delivery.stored === LineupDeliveryStatusEnum.UNCERTAIN;

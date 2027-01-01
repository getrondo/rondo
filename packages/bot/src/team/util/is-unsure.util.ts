import { LineupDeliveryStatusEnum } from '@rondo/db';

import type { PlannedDeliveryType } from '../type/planned-delivery.type.ts';

export const isUnsure = (delivery: PlannedDeliveryType): boolean =>
    delivery.stored === LineupDeliveryStatusEnum.CLAIMED || delivery.stored === LineupDeliveryStatusEnum.UNCERTAIN;

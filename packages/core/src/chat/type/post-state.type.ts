import type { LineupDeliveryStatusEnum } from '@rondo/db';

export type PostStateType = 'none' | 'busy' | LineupDeliveryStatusEnum.SENT | LineupDeliveryStatusEnum.UNCERTAIN;

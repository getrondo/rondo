import { LineupDeliveryStatusEnum } from '../enum/lineup-delivery-status.enum.ts';

import { play } from './play.constant.ts';

export const lineupDeliveryStatusEnum = play.enum('lineup_delivery_status', LineupDeliveryStatusEnum);

import { isDefined } from '@rnw-community/shared';
import { type gamePost, LineupDeliveryStatusEnum } from '@rondo/db';

import { requestLeaseMs } from '../../@generic/constant/request-lease-ms.constant.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';

import type { PostStateType } from '../type/post-state.type.ts';

export const postStateOf = (row: typeof gamePost.$inferSelect | undefined, now: Date): PostStateType => {
    if (!isDefined(row)) {
        return 'none';
    }
    const { status } = row;
    switch (status) {
        case LineupDeliveryStatusEnum.CLAIMED: {
            return row.updatedAt > addMillis(now, -requestLeaseMs) ? 'busy' : LineupDeliveryStatusEnum.UNCERTAIN;
        }
        case LineupDeliveryStatusEnum.SENT:
        case LineupDeliveryStatusEnum.UNCERTAIN: {
            return status;
        }
        case LineupDeliveryStatusEnum.REFUSED:
        case null: {
            return 'none';
        }
        default: {
            return status satisfies never;
        }
    }
};

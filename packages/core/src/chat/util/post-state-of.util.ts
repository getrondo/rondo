import { isDefined } from '@rnw-community/shared';

import { requestLeaseMs } from '../../@generic/constant/request-lease-ms.constant.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';

import type { PostStateType } from '../type/post-state.type.ts';
import type { gamePost } from '@rondo/db';

export const postStateOf = (row: typeof gamePost.$inferSelect | undefined, now: Date): PostStateType => {
    if (!isDefined(row)) {
        return 'none';
    }
    const { status } = row;
    switch (status) {
        case 'claimed': {
            return row.updatedAt > addMillis(now, -requestLeaseMs) ? 'busy' : 'uncertain';
        }
        case 'sent':
        case 'uncertain': {
            return status;
        }
        case 'refused':
        case null: {
            return 'none';
        }
        default: {
            status satisfies never;
            return 'none';
        }
    }
};

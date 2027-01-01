import { closedStatuses } from '../constant/closed-statuses.constant.ts';

import type { SessionStatusEnum } from '@rondo/contracts';

export const isClosed = (status: SessionStatusEnum): status is (typeof closedStatuses)[number] =>
    closedStatuses.some(closed => closed === status);

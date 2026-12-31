import { closedStatuses } from '../constant/closed-statuses.constant.ts';

import type { SessionStatusEnum } from '@rondo/contracts';

export const isClosed = (status: `${SessionStatusEnum}`): boolean => closedStatuses.some(closed => closed === status);

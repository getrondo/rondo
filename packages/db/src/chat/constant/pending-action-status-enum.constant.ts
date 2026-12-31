import { PendingActionStatusEnum } from '../enum/pending-action-status.enum.ts';

import { comms } from './comms.constant.ts';

export const pendingActionStatusEnum = comms.enum('pending_action_status', PendingActionStatusEnum);

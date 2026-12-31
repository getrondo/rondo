import { CancelReasonEnum } from '@rondo/contracts';

import { scheduling } from './scheduling.constant.ts';

export const cancelReasonEnum = scheduling.enum('cancel_reason', CancelReasonEnum);

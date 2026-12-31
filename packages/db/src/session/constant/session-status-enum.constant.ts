import { SessionStatusEnum } from '@rondo/contracts';

import { scheduling } from './scheduling.constant.ts';

export const sessionStatusEnum = scheduling.enum('session_status', SessionStatusEnum);

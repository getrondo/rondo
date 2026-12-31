import { SignupStatusEnum } from '@rondo/contracts';

import { scheduling } from './scheduling.constant.ts';

export const signupStatusEnum = scheduling.enum('signup_status', SignupStatusEnum);

import { SignupPriorityEnum } from '../enum/signup-priority.enum.ts';

import { scheduling } from './scheduling.constant.ts';

export const signupPriorityEnum = scheduling.enum('signup_priority', SignupPriorityEnum);

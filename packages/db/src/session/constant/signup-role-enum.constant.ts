import { SignupRoleEnum } from '@rondo/contracts';

import { scheduling } from './scheduling.constant.ts';

export const signupRoleEnum = scheduling.enum('signup_role', SignupRoleEnum);

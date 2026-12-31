import { MembershipStatusEnum } from '@rondo/contracts';

import { org } from './org.constant.ts';

export const membershipStatusEnum = org.enum('membership_status', MembershipStatusEnum);

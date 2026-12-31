import { AccountKindEnum } from '../enum/account-kind.enum.ts';

import { finance } from './finance.constant.ts';

export const accountKindEnum = finance.enum('account_kind', AccountKindEnum);

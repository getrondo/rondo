import { TxnKindEnum } from '../enum/txn-kind.enum.ts';

import { finance } from './finance.constant.ts';

export const txnKindEnum = finance.enum('txn_kind', TxnKindEnum);

import { say } from './say.util.ts';

import type { TapInterface } from '../interface/tap.interface.ts';
import type { EntryBodySchema, PhoneSchema } from '@rondo/contracts';

export const creditGoal = (
    phone: typeof PhoneSchema.Type,
    tap: TapInterface,
    goal: Omit<typeof EntryBodySchema.cases.credit.Type, 'kind'>
): typeof PhoneSchema.Type => say(phone, tap, [{ kind: 'credit', ...goal }]);

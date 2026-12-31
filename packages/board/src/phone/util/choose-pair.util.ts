import { slotOf } from './slot-of.util.ts';
import { withSlot } from './with-slot.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { PairType } from '../../game/type/pair.type.ts';
import type { PhoneSchema } from '@rondo/contracts';

export const choosePair = (phone: typeof PhoneSchema.Type, field: FieldType, pair: PairType): typeof PhoneSchema.Type =>
    withSlot(phone, field, { ...slotOf(phone, field), pair });

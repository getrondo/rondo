import { hasClock } from './has-clock.util.ts';
import { slotOf } from './slot-of.util.ts';
import { withSlot } from './with-slot.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { PairType } from '../../game/type/pair.type.ts';
import type { PhoneSchema } from '@rondo/contracts';

export const choosePair = (phone: typeof PhoneSchema.Type, field: FieldType, pair: PairType): typeof PhoneSchema.Type => {
    const other = field === 1 ? 2 : 1;
    const slot = slotOf(phone, other);
    const chosen = withSlot(phone, field, { ...slotOf(phone, field), pair });
    // The latest explicit choice replaces a conflicting selection that has not started yet
    if (!hasClock(slot.clock) && slot.pair?.some(team => pair.includes(team))) {
        return withSlot(chosen, other, { ...slot, pair: null });
    }
    return chosen;
};

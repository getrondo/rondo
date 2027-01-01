import { isDefined } from '@rnw-community/shared';

import { fieldView } from './field-view.util.ts';
import { slotOf } from './slot-of.util.ts';
import { spentOf } from './spent-of.util.ts';
import { withSlot } from './with-slot.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { FieldActionType } from '../type/field-action.type.ts';

export const toggleClock =
    (field: FieldType): FieldActionType =>
    (phone, board, { now }) => {
        const { teams, waiting } = fieldView(phone, board, field);
        if (waiting) {
            return phone;
        }
        const slot = slotOf(phone, field);
        const { startedAt } = slot.clock;
        const clock = isDefined(startedAt) ? { startedAt: null, spentMs: spentOf(slot.clock, now) } : { ...slot.clock, startedAt: now };

        // A running clock keeps its teams, whatever ends on the other pitch
        return withSlot(phone, field, { clock, pair: teams });
    };

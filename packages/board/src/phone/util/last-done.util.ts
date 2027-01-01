import { isDefined } from '@rnw-community/shared';

import { recordOf } from './record-of.util.ts';
import { slotOf } from './slot-of.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { PhoneSchema } from '@rondo/contracts';

type Done = (typeof PhoneSchema.Type)['done'][number];

export const lastDone = (phone: typeof PhoneSchema.Type, field: FieldType): Done | null => {
    const last = phone.done.findLast(entry => entry.field === field);
    if (last?.kind !== 'end' || phone.board?.rules.fieldCount === 1) {
        return last ?? null;
    }
    const other = field === 1 ? 2 : 1;
    const active = isDefined(phone.board) ? recordOf(phone.board, phone.pending).active : null;
    const busy = active?.get(other)?.teams ?? slotOf(phone, other).pair;
    return last.teams.some(team => busy?.includes(team)) ? null : last;
};

import { isDefined } from '@rnw-community/shared';

import { recordOf } from './record-of.util.ts';
import { slotOf } from './slot-of.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { PhoneSchema } from '@rondo/contracts';

type Done = (typeof PhoneSchema.Type)['done'][number];

export const lastDone = (phone: typeof PhoneSchema.Type, field: FieldType): Done | null => {
    const last = phone.done.findLast(entry => entry.field === field);
    const { board, pending } = phone;
    if (!isDefined(last) || !isDefined(board)) {
        return null;
    }
    // Another phone may have finished this match or started the next one
    const { active, matches } = recordOf(board, pending);
    if (last.kind === 'goal') {
        return active.get(field)?.goals.some(goal => goal.id === last.goalId) ? last : null;
    }
    const latest = matches.findLast(match => match.field === field && match.isFinal);
    if (active.has(field) || latest?.id !== last.matchId) {
        return null;
    }
    if (board.rules.fieldCount === 1) {
        return last;
    }
    const other = field === 1 ? 2 : 1;
    const busy = active.get(other)?.teams ?? slotOf(phone, other).pair;
    return last.teams.some(team => busy?.includes(team)) ? null : last;
};

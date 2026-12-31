import { isDefined } from '@rnw-community/shared';

import { lastDone } from './last-done.util.ts';
import { say } from './say.util.ts';
import { withSlot } from './with-slot.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { TapInterface } from '../interface/tap.interface.ts';
import type { PhoneSchema } from '@rondo/contracts';

export const undoLast = (phone: typeof PhoneSchema.Type, tap: TapInterface, field: FieldType): typeof PhoneSchema.Type => {
    const last = lastDone(phone, field);

    if (!isDefined(last)) {
        return phone;
    }

    const rest: typeof PhoneSchema.Type = { ...phone, done: phone.done.filter(entry => entry !== last) };

    return last.kind === 'goal'
        ? say(rest, tap, [{ kind: 'remove', targetId: last.goalId }])
        : withSlot(say(rest, tap, [{ kind: 'reopen', matchId: last.matchId }]), last.field, { clock: last.clock, pair: last.teams });
};

import { isDefined } from '@rnw-community/shared';

import { idle } from '../constant/idle.constant.ts';

import { recordOf } from './record-of.util.ts';
import { slotOf } from './slot-of.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { PhoneEntryType } from '../type/phone-entry.type.ts';
import type { BoardAnswerSchema, PhoneSchema } from '@rondo/contracts';

// Taps made while the request was on its way stay on the phone
export const receive = (
    phone: typeof PhoneSchema.Type,
    sent: readonly Pick<PhoneEntryType, 'id'>[],
    answer: typeof BoardAnswerSchema.Type
): typeof PhoneSchema.Type => {
    const arrived = new Set(sent.map(({ id }) => id));
    // A reply already in flight can predate the board another window just saved
    const update = isDefined(answer.board) && answer.board.entries.length >= (phone.board?.entries.length ?? 0);
    const next: typeof PhoneSchema.Type = {
        ...phone,
        board: update ? answer.board : phone.board,
        mark: update ? answer.mark : phone.mark,
        pending: phone.pending.filter(({ id }) => !arrived.has(id))
    };

    if (!isDefined(phone.board) || !update) {
        return next;
    }

    const before = recordOf(phone.board, phone.pending);
    const after = recordOf(answer.board, next.pending);
    const slotAfter = (field: FieldType): (typeof PhoneSchema.Type)['fields'][0] => {
        const slot = slotOf(phone, field);
        const open = before.active.get(field);
        const current = after.active.get(field);
        const clear = { clock: idle, pair: null };
        if (isDefined(open)) {
            return open.id === current?.id ? slot : clear;
        }
        const { pair } = slot;
        if (!isDefined(pair)) {
            return slot;
        }
        // A late upload can take the place of a finished card match while the next clock runs
        const known = new Set([...before.byId].filter(([, match]) => match.isFinal).map(([id]) => after.byId.get(id)?.id));
        const replaced = after.matches.some(
            match =>
                !known.has(match.id) &&
                (match.field === field
                    ? match.isFinal || !pair.every(team => match.teams.includes(team))
                    : match.teams.some(team => pair.includes(team)))
        );
        return replaced || field > (next.board?.rules.fieldCount ?? 0) ? clear : slot;
    };

    return { ...next, fields: [slotAfter(1), slotAfter(2)] };
};

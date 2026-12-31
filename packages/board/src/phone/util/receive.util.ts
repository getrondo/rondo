import { isDefined } from '@rnw-community/shared';

import { idle } from '../constant/idle.constant.ts';

import { recordOf } from './record-of.util.ts';
import { slotOf } from './slot-of.util.ts';

import type { GameRecordInterface } from '../../game/interface/game-record.interface.ts';
import type { RecordedMatchInterface } from '../../game/interface/recorded-match.interface.ts';
import type { FieldType } from '../../game/type/field.type.ts';
import type { PhoneEntryType } from '../type/phone-entry.type.ts';
import type { BoardAnswerSchema, PhoneSchema } from '@rondo/contracts';

const endedOn = (record: GameRecordInterface, field: FieldType): readonly RecordedMatchInterface[] =>
    record.matches.filter(match => match.field === field && match.isFinal);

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
        const open = before.matches.findLast(match => match.field === field && !match.isFinal);
        const known = new Set(endedOn(before, field).map(({ id }) => id));
        // Without a goal the match has no id here yet, so its teams tell
        const isOver = endedOn(after, field).some(({ id, teams }) =>
            isDefined(open) ? id === open.id : !known.has(id) && slot.pair?.every(team => teams.includes(team)) === true
        );

        // Another phone ended the match whose clock still runs here
        return isOver ? { clock: idle, pair: null } : slot;
    };

    return { ...next, fields: [slotAfter(1), slotAfter(2)] };
};

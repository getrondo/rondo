import { isDefined } from '@rnw-community/shared';
import { MatchIdSchema, type EntryBodySchema } from '@rondo/contracts';

import { idle } from '../constant/idle.constant.ts';
import { mostUndo } from '../constant/most-undo.constant.ts';

import { fieldView } from './field-view.util.ts';
import { say } from './say.util.ts';
import { withSlot } from './with-slot.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { FieldActionType } from '../type/field-action.type.ts';

export const endMatch =
    (field: FieldType, leaves?: number): FieldActionType =>
    (phone, board, tap) => {
        const { waiting, final, match, teams, score, clock } = fieldView(phone, board, field);
        if (waiting || isDefined(final)) {
            return phone;
        }
        const matchId = match?.id ?? MatchIdSchema.make(tap.newId());
        const bodies: readonly (typeof EntryBodySchema.Type)[] = [
            { kind: 'score', matchId, teams, goals: score, field },
            ...(isDefined(leaves) ? [{ kind: 'leaves' as const, matchId, team: leaves }] : [])
        ];

        const done = [...phone.done, { kind: 'end' as const, matchId, teams, field, clock }].slice(-mostUndo);

        return withSlot({ ...say(phone, tap, bodies), board: phone.board ?? board, done }, field, { clock: idle, pair: null });
    };

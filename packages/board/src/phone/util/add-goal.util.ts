import { type EntryIdType, MatchIdSchema, type EntryBodySchema } from '@rondo/contracts';

import { mostUndo } from '../constant/most-undo.constant.ts';

import { fieldView } from './field-view.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { FieldActionType } from '../type/field-action.type.ts';

export const addGoal =
    (field: FieldType, side: 0 | 1, goalId: EntryIdType): FieldActionType =>
    (phone, board, tap) => {
        const { waiting, match, teams } = fieldView(phone, board, field);
        if (waiting) {
            return phone;
        }
        const body: typeof EntryBodySchema.Type = {
            kind: 'goal',
            matchId: match?.id ?? MatchIdSchema.make(tap.newId()),
            teams,
            side,
            field
        };

        return {
            ...phone,
            board: phone.board ?? board,
            pending: [...phone.pending, { id: goalId, happenedAt: tap.now, body }],
            done: [...phone.done, { kind: 'goal' as const, goalId, team: teams[side], field }].slice(-mostUndo)
        };
    };

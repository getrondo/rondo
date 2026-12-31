import { mostUndo } from '../constant/most-undo.constant.ts';

import { fieldView } from './field-view.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { FieldActionType } from '../type/field-action.type.ts';
import type { EntryBodySchema } from '@rondo/contracts';

export const addGoal =
    (field: FieldType, side: 0 | 1, goalId: string): FieldActionType =>
    (phone, board, tap) => {
        const { match, teams } = fieldView(phone, board, field);
        const body: typeof EntryBodySchema.Type = { kind: 'goal', matchId: match?.id ?? tap.newId(), teams, side, field };

        return {
            ...phone,
            pending: [...phone.pending, { id: goalId, happenedAt: tap.now, body }],
            done: [...phone.done, { kind: 'goal' as const, goalId, team: teams[side], field }].slice(-mostUndo)
        };
    };

import { isDefined } from '@rnw-community/shared';

import { suggestMatch } from '../../game/util/suggest-match.util.ts';

import { hasClock } from './has-clock.util.ts';
import { recordOf } from './record-of.util.ts';
import { slotOf } from './slot-of.util.ts';
import { teamsOf } from './teams-of.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { PairType } from '../../game/type/pair.type.ts';
import type { RecordedMatchType } from '../../game/type/recorded-match.type.ts';
import type { FieldViewInterface } from '../interface/field-view.interface.ts';
import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';

// A winner without a score must not bring back the previous match
const lastScore = (history: readonly RecordedMatchType[], field: FieldType) => {
    const last = history.findLast(entry => entry.field === field);

    return last?.isFinal && isDefined(last.score) ? last : null;
};

export const fieldView = (phone: typeof PhoneSchema.Type, board: typeof BoardViewSchema.Type, field: FieldType): FieldViewInterface => {
    const record = recordOf(board, phone.pending);
    const { clock } = slotOf(phone, field);
    const { fieldCount, goalLimit } = board.rules;
    const { active } = record;
    const match = active.get(field) ?? null;
    const other = field === 1 ? 2 : 1;
    const ordinals = teamsOf(board);
    const { teams, busy, resting, next, waiting, history } = suggestMatch(
        {
            teams: ordinals,
            record,
            rules: board.rules,
            livePair: pitch => slotOf(phone, pitch).pair
        },
        field
    );
    // Keep the final score separate from the match that can receive a goal
    const isBegun = !waiting && (isDefined(match) || hasClock(clock));
    const final = ordinals.length === 2 && !isBegun ? lastScore(history, field) : null;
    const score: PairType = match?.score ?? [0, 0];
    const slot = slotOf(phone, other);
    const playing = active.get(other)?.teams ?? (hasClock(slot.clock) ? slot.pair : null);
    const shared = fieldCount === 2 && isDefined(playing) && next?.kind === 'pair' && next.teams.some(team => resting.includes(team));
    // A suggested opponent on an unrecorded pitch must not prevent an offline choice
    const free = ordinals.filter(team => fieldCount === 1 || !playing?.includes(team));
    const pairs = free.flatMap((left, index) => free.slice(index + 1).map((right): PairType => [left, right]));

    return {
        field,
        match,
        final,
        teams,
        score: final?.score ?? score,
        clock,
        isBegun,
        canChange: waiting || (!isDefined(match) && pairs.length > 1),
        pairs,
        isGoalLimit: isDefined(goalLimit) && Math.max(...score) >= goalLimit,
        waiting,
        next: !isDefined(next) || shared ? { kind: 'shared' } : next,
        resting,
        busy
    };
};

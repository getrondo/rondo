import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { winnerOfMatch } from './winner-of-match.util.ts';

import type { WaitingInterface } from '../interface/waiting.interface.ts';
import type { EntryType } from '../type/entry.type.ts';
import type { RecordedMatchType } from '../type/recorded-match.type.ts';
import type { EntryIdType, MatchIdType } from '@rondo/contracts';

interface Results {
    readonly finishes: ReadonlyMap<MatchIdType, EntryType>;
    readonly goals: ReadonlyMap<EntryIdType, { readonly time: number | undefined }>;
    readonly waiting: readonly WaitingInterface[];
}

// Only adjacent, mutually nearest finishes can be one match. Keep the board at the earlier position without rewriting either entry.
// Recomputing from surviving finals means undo, removal, split batches, retries and old phones need no special handling
export const distinctMatches = (matches: readonly RecordedMatchType[], { finishes, goals, waiting }: Results, minutes: number) => {
    const byId = new Map(matches.map(match => [match.id, match]));
    const finals = matches.flatMap(match => {
        const { body, happenedAt: time } = finishes.get(match.id) ?? {};
        if (!match.isFinal || !isDefined(time) || (body?.kind !== 'score' && body?.kind !== 'outcome')) {
            return [];
        }
        return [{ match, time, body, fromCard: body.kind === 'outcome' || body.card === true }];
    });
    type Final = (typeof finals)[number];
    const nearest = ({ match, fromCard, time }: Final) => {
        const gap = (other: Final) => Math.abs(time - other.time);
        const field = finals.filter(other => other.match.field === match.field);
        const [first, second] = field
            .filter(other => gap(other) < minutes * 30_000 && gap(other) <= 120_000)
            .filter(other => other.fromCard !== fromCard && match.teams.every(team => other.match.teams.includes(team)))
            .toSorted((left, right) => gap(left) - gap(right));
        if (!isDefined(first) || (isDefined(second) && gap(first) === gap(second))) {
            return null;
        }
        const start = Math.min(time, first.time);
        const end = Math.max(time, first.time);
        return field.some(other => start < other.time && other.time < end) ? null : first;
    };
    for (const card of finals) {
        const board = card.fromCard && isEmptyArray(card.match.goals) ? nearest(card) : null;
        if (board?.body.kind !== 'score' || nearest(board) !== card) {
            continue;
        }
        const { match } = card;
        const disputed = waiting.some(({ body }) =>
            'matchId' in body ? body.matchId === match.id : body.kind === 'remove' && body.targetId === match.id
        );
        // A teammate can tap the winner just before the deciding goal, but never before the first one
        const began = isEmptyArray(board.match.goals) || board.match.goals.some(goal => (goals.get(goal.id)?.time ?? 0) <= card.time);
        const { score, teams, winner } = match;
        const agrees = (result: typeof board.body.goals) =>
            isDefined(score)
                ? teams.every((team, side) => score[side] === result[board.match.teams.indexOf(team)])
                : winner === winnerOfMatch({ teams: board.match.teams, score: result });
        if (!disputed && began && (agrees(board.body.goals) || (isDefined(board.match.score) && agrees(board.match.score)))) {
            byId.set(match.id, board.match);
        }
    }
    return byId;
};

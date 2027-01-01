import { suggestMatch, type RecordedMatchInterface } from '@rondo/board';
import { digestOf, type GameViewInterface } from '@rondo/core';

export const matchTurn = (view: GameViewInterface, field: RecordedMatchInterface['field']) => {
    const { rules, record, entries } = view;
    const teams = view.teams.map(team => team.ordinal);
    const { history, waiting, teams: pair, ask } = suggestMatch({ teams, rules, record }, field);
    const matches = history.filter(match => match.field === field);

    // Include the last write even after undo, so an old tap cannot put the match back
    const ids = new Set<string>(matches.map(match => match.id));
    const index = entries.findLastIndex(
        ({ body }) => ('field' in body && body.field === field) || (body.kind === 'remove' && ids.has(body.targetId))
    );
    const position = `${field}${digestOf([index, matches, rules, teams, waiting ? null : pair])}`;

    return { field, teams: pair, ask, position, waiting, last: matches.at(-1), latest: history.at(-1) };
};

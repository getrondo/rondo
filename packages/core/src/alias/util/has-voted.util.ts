import { cumulative } from './cumulative.util.ts';

import type { SquadInterface } from '../interface/squad.interface.ts';

export const hasVoted = (games: readonly SquadInterface[], personId: string): number[] =>
    cumulative(games.map(({ yes }) => yes?.has(personId) === true));

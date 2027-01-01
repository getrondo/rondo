import { cumulative } from './cumulative.util.ts';

import type { SquadInterface } from '../interface/squad.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const hasVoted = (games: readonly SquadInterface[], personId: PersonIdType): number[] =>
    cumulative(games.map(({ yes }) => yes?.has(personId) === true));

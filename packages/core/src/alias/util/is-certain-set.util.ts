import { minGames } from '../constant/min-games.constant.ts';

import type { PersonSetInterface } from '../interface/person-set.interface.ts';

const minSetScore = 0.85;

const minSetMargin = 0.08;

export const isCertainSet = ({ games, score, margin }: PersonSetInterface): boolean =>
    games >= minGames && score >= minSetScore && margin >= minSetMargin;

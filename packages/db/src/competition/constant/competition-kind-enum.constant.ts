import { CompetitionKindEnum } from '../enum/competition-kind.enum.ts';

import { league } from './league.constant.ts';

export const competitionKindEnum = league.enum('competition_kind', CompetitionKindEnum);

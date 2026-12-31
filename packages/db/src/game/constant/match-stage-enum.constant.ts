import { MatchStageEnum } from '../enum/match-stage.enum.ts';

import { play } from './play.constant.ts';

export const matchStageEnum = play.enum('match_stage', MatchStageEnum);

import { DrawRuleEnum } from '@rondo/contracts';

import { play } from './play.constant.ts';

export const drawRuleEnum = play.enum('draw_rule', DrawRuleEnum);

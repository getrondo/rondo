import { WinRuleEnum } from '@rondo/contracts';

import { play } from './play.constant.ts';

export const winRuleEnum = play.enum('win_rule', WinRuleEnum);

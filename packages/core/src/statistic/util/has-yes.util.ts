import { VoteChoiceEnum } from '@rondo/contracts';

import type { PersonGameInterface } from '../interface/person-game.interface.ts';

export const hasYes = ({ polls }: Pick<PersonGameInterface, 'polls'>): boolean => polls.some(({ choice }) => choice === VoteChoiceEnum.YES);

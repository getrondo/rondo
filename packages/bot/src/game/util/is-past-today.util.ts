import { isDefined } from '@rnw-community/shared';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';

export const isPastToday = (data: NewGameDataInterface, localDate: string | null, localTime: string | null) =>
    localDate === data.today && isDefined(localTime) && localTime <= data.nowTime;

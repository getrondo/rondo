import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { gameDurationMinutes } from '../constant/game-duration-minutes.constant.ts';

import { instantOf } from './instant-of.util.ts';

export const gameTimes = (localDate: string, localTime: string, timezone: string) => {
    const startsAt = instantOf(localDate, localTime, timezone);

    return { localDate, startsAt, endsAt: addMillis(startsAt, gameDurationMinutes * 60_000) };
};

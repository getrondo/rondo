import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { gameDurationMinutes } from '../constant/game-duration-minutes.constant.ts';

export const gameEnd = (startsAt: Date): Date => addMillis(startsAt, gameDurationMinutes * 60_000);

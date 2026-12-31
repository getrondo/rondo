import { addDays } from '../../@generic/util/add-days.util.ts';
import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';

export const nextOn = (weekday: number, from: string): string => addDays(from, (weekday - weekdayOf(from) + 7) % 7);

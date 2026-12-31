import { guestSuffix } from '../constant/guest-suffix.constant.ts';

export const guestsIn = (text: string): number => Number(guestSuffix.exec(text)?.[1] ?? 0);

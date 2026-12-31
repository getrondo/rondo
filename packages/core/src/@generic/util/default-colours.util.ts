import { badges } from '../constant/badges.constant.ts';

import type { BadgeColourEnum } from '@rondo/contracts';

export const defaultColours = (count: number, preferred: readonly `${BadgeColourEnum}`[]): `${BadgeColourEnum}`[] => {
    const order = [...new Set([...preferred, ...badges.map(entry => entry.colour)])];

    return order.slice(0, count);
};

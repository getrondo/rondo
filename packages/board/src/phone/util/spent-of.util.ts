import { isDefined } from '@rnw-community/shared';

import type { ClockType } from '../type/clock.type.ts';

export const spentOf = ({ startedAt, spentMs }: ClockType, now: number): number =>
    spentMs + (isDefined(startedAt) ? Math.max(0, now - startedAt) : 0);

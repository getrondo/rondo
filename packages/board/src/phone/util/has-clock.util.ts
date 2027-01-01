import { isDefined } from '@rnw-community/shared';

import type { ClockType } from '../type/clock.type.ts';

export const hasClock = ({ startedAt, spentMs }: ClockType): boolean => isDefined(startedAt) || spentMs > 0;

import type { TierType } from '../type/tier.type.ts';

export const tierLevels: Readonly<Record<TierType, number>> = { new: 3, normal: 5, strong: 8 };

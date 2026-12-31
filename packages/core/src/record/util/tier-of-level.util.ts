import { tierLevels } from '../constant/tier-levels.constant.ts';

import type { TierType } from '../type/tier.type.ts';

export const tierOfLevel = (level: number): TierType => {
    if (level <= tierLevels.new) {
        return 'new';
    }

    return level >= 7 ? 'strong' : 'normal';
};

import { isDefined } from '@rnw-community/shared';

import type { GameSettingsSchema } from '@rondo/contracts';

export const shorterMatches = (
    { minutes, twoMinutes }: Pick<typeof GameSettingsSchema.Type, 'minutes' | 'twoMinutes'>,
    duration: number
) => {
    const regular = minutes > duration;
    const pair = isDefined(twoMinutes) && twoMinutes > duration;
    if (!regular && !pair) {
        return null;
    }
    return { ...(regular ? { minutes: duration } : {}), ...(pair ? { twoMinutes: duration } : {}) };
};

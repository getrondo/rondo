import { createHash } from 'node:crypto';

import { keyPrefix } from '../constant/key-prefix.constant.ts';

// The key survives normalizeAlias, so a masked nickname is looked up like any other
export const erasedKey = (communityId: string, name: string): string =>
    keyPrefix + createHash('sha256').update(`${communityId}|${name}`).digest('hex');

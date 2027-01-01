import { createHash } from 'node:crypto';

import { keyPrefix } from '../constant/key-prefix.constant.ts';

import type { CommunityIdType } from '@rondo/contracts';

// The key survives normalizeAlias, so a masked nickname is looked up like any other
export const erasedKey = (communityId: CommunityIdType, name: string): string =>
    keyPrefix + createHash('sha256').update(`${communityId}|${name}`).digest('hex');

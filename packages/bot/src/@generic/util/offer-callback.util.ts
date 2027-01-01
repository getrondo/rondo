import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { CommunityIdSchema, type CommunityIdType } from '@rondo/contracts';
import { toShortId } from '@rondo/core';

import { fromShortId } from './from-short-id.util.ts';

export const offerCallback = {
    build: (communityId: CommunityIdType, startsAt: Date, op: 'ok' | 'edit' | 'mute') =>
        `o:${toShortId(communityId)}:${startsAt.getTime()}:${op}`,
    parse: (data: string) => {
        const [family, short = '', time = '', op, ...rest] = data.split(':');
        const communityId = fromShortId(short, CommunityIdSchema);
        if (
            family !== 'o' ||
            !isDefined(communityId) ||
            !/^\d{13}$/u.test(time) ||
            isNotEmptyArray(rest) ||
            (op !== 'ok' && op !== 'edit' && op !== 'mute')
        ) {
            return null;
        }
        return { family, communityId, startsAt: new Date(Number(time)), op } as const;
    }
};

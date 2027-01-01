import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { CommunityIdSchema, SessionIdSchema, type CommunityIdType, type SessionIdType } from '@rondo/contracts';
import { toShortId } from '@rondo/core';

import { fromShortId } from './from-short-id.util.ts';

const parsePreference = (id: string, op: 'open' | 'on' | 'off' | 'again', day: string | undefined) => {
    const communityId = fromShortId(id, CommunityIdSchema);
    if (!isDefined(communityId)) {
        return null;
    }
    if (op === 'open') {
        return isDefined(day) ? null : ({ op, communityId } as const);
    }
    if (day === 'memories' && op !== 'again') {
        return { op: 'memories', communityId, enabled: op === 'on' } as const;
    }
    return isDefined(day) && /^(?:-1|[0-6])$/u.test(day)
        ? ({ op: 'preference', communityId, day: Number(day), enabled: op !== 'off', resume: op === 'again' } as const)
        : null;
};

export const signupCallback = {
    open: (communityId?: CommunityIdType) => (isDefined(communityId) ? `s:${toShortId(communityId)}:open` : 's:me'),
    preference: (communityId: CommunityIdType, day: number | 'memories', op: 'again' | 'on' | 'off') =>
        `s:${toShortId(communityId)}:${op}:${day}`,
    ask: (sessionId: SessionIdType, count: number, card: boolean) => `s:${toShortId(sessionId)}:${card ? 'card' : 'ask'}:${count}`,
    game: (sessionId: SessionIdType, op: 'yes' | 'no' | 'skip') => `s:${toShortId(sessionId)}:${op}`,
    parse: (data: string) => {
        const [family, id = '', op, day, ...rest] = data.split(':');
        if (family !== 's' || isNotEmptyArray(rest)) {
            return null;
        }
        if (data === 's:me') {
            return { op: 'open', communityId: null } as const;
        }
        if (op === 'open' || op === 'on' || op === 'off' || op === 'again') {
            return parsePreference(id, op, day);
        }
        const sessionId = fromShortId(id, SessionIdSchema);
        if ((op === 'ask' || op === 'card') && isDefined(sessionId) && isDefined(day) && /^[1-6]$/u.test(day)) {
            return { sessionId, op: 'ask', card: op === 'card', count: Number(day) } as const;
        }
        return isDefined(sessionId) && !isDefined(day) && (op === 'yes' || op === 'no' || op === 'skip')
            ? ({ sessionId, op } as const)
            : null;
    }
};

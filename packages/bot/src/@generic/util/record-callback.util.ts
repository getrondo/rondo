import { isDefined } from '@rnw-community/shared';
import { SessionIdSchema, type SessionIdType } from '@rondo/contracts';

import { fromShortId } from './from-short-id.util.ts';
import { toShortId } from './to-short-id.util.ts';

const pattern = /^r:(?<session>[\w-]{22}):(?<op>[a-z]+)(?<args>(?::[\w-]+)*)$/u;

const build = (sessionId: SessionIdType, op: string, ...args: readonly (string | number)[]): string =>
    ['r', toShortId(sessionId), op, ...args].join(':');

const parse = (data: string) => {
    const groups = pattern.exec(data)?.groups;
    const sessionId = fromShortId(groups?.session ?? '', SessionIdSchema);

    return isDefined(groups) && isDefined(sessionId)
        ? { sessionId, op: groups.op ?? '', args: (groups.args ?? '').split(':').slice(1) }
        : null;
};

export const recordCallback = { build, parse };

import { isDefined } from '@rnw-community/shared';

import { fromShortId } from '../../utils/from-short-id.util';
import { toShortId } from '../../utils/to-short-id.util';

const pattern = /^r:(?<session>[\w-]{22}):(?<op>[a-z]+)(?<args>(?::[\w-]+)*)$/u;

export const recordData = (sessionId: string, op: string, ...args: readonly (string | number)[]): string =>
    ['r', toShortId(sessionId), op, ...args].join(':');

export const parseRecordData = (data: string) => {
    const groups = pattern.exec(data)?.groups;
    const sessionId = fromShortId(groups?.session ?? '');

    return isDefined(groups) && isDefined(sessionId)
        ? { sessionId, op: groups.op ?? '', args: (groups.args ?? '').split(':').slice(1) }
        : null;
};

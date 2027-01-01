import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { SessionIdSchema } from '@rondo/contracts';

import { fromShortId } from './from-short-id.util.ts';
import { toShortId } from './to-short-id.util.ts';

import type { TeamsBaseInterface } from '../interface/teams-base.interface.ts';
import type { TeamsTapInterface } from '../interface/teams-tap.interface.ts';
const tapPattern = /^t:(?<id>[\w-]{22}):(?<version>\d{1,6}):(?<page>\d):(?<op>[A-Za-z]{1,2})((?::[\w-]{1,22}){0,3})$/u;

const build = (base: TeamsBaseInterface, op: string, args: readonly (string | number)[] = []): string =>
    ['t', toShortId(base.sessionId), base.version, base.page, op, ...args].join(':');

const parse = (data: string): TeamsTapInterface | null => {
    const match = tapPattern.exec(data);
    const sessionId = fromShortId(match?.groups?.id ?? '', SessionIdSchema);

    if (!isDefined(match) || !isDefined(sessionId)) {
        return null;
    }

    return {
        sessionId,
        version: Number(match.groups?.version),
        page: Number(match.groups?.page),
        op: match.groups?.op ?? '',
        args: (match[5] ?? '').split(':').filter(part => isNotEmptyString(part))
    };
};

export const teamsCallback = { build, parse };

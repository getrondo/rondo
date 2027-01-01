import { foldRecord } from '../../game/util/fold-record.util.ts';

import { activeMatches } from './active-matches.util.ts';
import { teamsOf } from './teams-of.util.ts';

import type { GameRecordInterface } from '../../game/interface/game-record.interface.ts';
import type { PhoneEntryType } from '../type/phone-entry.type.ts';
import type { BoardViewSchema } from '@rondo/contracts';

type LiveRecord = GameRecordInterface & { readonly active: ReturnType<typeof activeMatches> };

let latest: {
    readonly board: typeof BoardViewSchema.Type;
    readonly pending: readonly PhoneEntryType[];
    readonly record: LiveRecord;
} | null = null;

// The clock asks four times a second, and a long evening would drain the phone if every answer were worked out again
export const recordOf = (board: typeof BoardViewSchema.Type, pending: readonly PhoneEntryType[]): LiveRecord => {
    if (latest?.board !== board || latest.pending !== pending) {
        const own = pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: board.isAdmin }));
        const entries = [...board.entries, ...own];
        const record = foldRecord(entries, teamsOf(board));
        latest = { board, pending, record: { ...record, active: activeMatches(entries, record.matches, board.rules.fieldCount) } };
    }

    return latest.record;
};

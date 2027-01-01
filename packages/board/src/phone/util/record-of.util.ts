import { foldRecord } from '../../game/util/fold-record.util.ts';

import { teamsOf } from './teams-of.util.ts';

import type { GameRecordInterface } from '../../game/interface/game-record.interface.ts';
import type { PhoneEntryType } from '../type/phone-entry.type.ts';
import type { BoardViewSchema } from '@rondo/contracts';

let latest: {
    readonly board: typeof BoardViewSchema.Type;
    readonly pending: readonly PhoneEntryType[];
    readonly record: GameRecordInterface;
} | null = null;

// The clock asks four times a second, and a long evening would drain the phone if every answer were worked out again
export const recordOf = (board: typeof BoardViewSchema.Type, pending: readonly PhoneEntryType[]): GameRecordInterface => {
    if (latest?.board !== board || latest.pending !== pending) {
        const own = pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: board.isAdmin }));
        latest = { board, pending, record: foldRecord([...board.entries, ...own], teamsOf(board), board.rules.fieldCount) };
    }

    return latest.record;
};

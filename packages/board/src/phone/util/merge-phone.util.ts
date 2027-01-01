import { isDefined } from '@rnw-community/shared';

import { receive } from './receive.util.ts';

import type { EntryIdType, PhoneSchema } from '@rondo/contracts';

// Corrections append entries too, so the longer record is the newer one
export const mergePhone = (
    current: typeof PhoneSchema.Type,
    stored: typeof PhoneSchema.Type,
    acknowledged: ReadonlySet<EntryIdType>
): typeof PhoneSchema.Type => {
    const known = new Set([...acknowledged, ...(current.board?.entries ?? []).map(({ id }) => id)]);
    const pending = new Map([...stored.pending, ...current.pending].map(entry => [entry.id, entry]));
    const merged = {
        ...current,
        pending: [...pending.values()].filter(({ id }) => !known.has(id)).toSorted((left, right) => left.happenedAt - right.happenedAt)
    };
    const { board, mark } = stored;
    const isNewer = isDefined(board) && isDefined(mark) && board.entries.length > (current.board?.entries.length ?? -1);

    return isNewer ? receive(merged, board.entries, { board, mark }) : merged;
};

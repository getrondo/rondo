import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { badgeOfRow } from '../../@generic/util/badge-of-row.util.ts';
import { paddedColours } from '../../@generic/util/padded-colours.util.ts';

import { initialState } from './initial-state.util.ts';
import { rebalanced } from './rebalanced.util.ts';
import { syncRoster } from './sync-roster.util.ts';

import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

interface StoredRow {
    readonly ordinal: number;
    readonly personId: PersonIdType | null;
    readonly isGk: boolean | null;
    readonly emoji: string | null;
    readonly name: string | null;
}

export const seededState = (inputs: TeamInputsInterface, rows: readonly StoredRow[]): typeof DraftStateSchema.Type | null => {
    const count = Math.max(0, ...rows.map(row => row.ordinal));

    if (count < 2) {
        return null;
    }

    const roster = inputs.members.map(member => member.personId);
    const playedIn = (row: StoredRow, ordinal: number | null): PersonIdType[] =>
        isDefined(row.personId) && roster.includes(row.personId) && (!isDefined(ordinal) || row.ordinal === ordinal) ? [row.personId] : [];
    const colourOf = (ordinal: number): string => {
        const row = rows.find(entry => entry.ordinal === ordinal);

        return badgeOfRow({ emoji: row?.emoji ?? null, name: row?.name ?? '' })?.colour ?? '';
    };
    const teams = Array.from({ length: count }, (_team, index) => rows.flatMap(row => playedIn(row, index + 1)));
    const colours = paddedColours(
        Array.from({ length: count }, (_team, index) => colourOf(index + 1)),
        count
    );
    const keepers = rows.flatMap(row => (row.isGk === true ? playedIn(row, null) : []));
    const seeded = syncRoster(
        { ...initialState({ variants: [], reasons: [], colours, keepers }), teams, keeperEdits: teams.flat() },
        roster
    );
    const placed = isNotEmptyArray(seeded.pending) ? rebalanced(inputs, seeded) : seeded;

    return { ...placed, history: [], joined: [], left: [], variant: -1 };
};

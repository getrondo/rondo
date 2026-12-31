import { isDefined } from '@rnw-community/shared';

import type { DraftStateSchema } from '@rondo/contracts';

type Snapshot = (typeof DraftStateSchema.Type)['history'][number];

const historyLimit = 5;

const snapshotOf = (state: typeof DraftStateSchema.Type): Snapshot => ({
    teams: state.teams,
    colours: state.colours,
    locks: state.locks,
    keepers: state.keepers,
    pending: state.pending
});

export const withChange = (state: typeof DraftStateSchema.Type, change: Partial<Snapshot>, variant = -1): typeof DraftStateSchema.Type => ({
    ...state,
    ...change,
    variant,
    history: [snapshotOf(state), ...state.history].slice(0, historyLimit)
});

export const playersOf = (state: typeof DraftStateSchema.Type): string[] => [...state.teams.flat(), ...state.pending];

export const teamIndexOf = (state: typeof DraftStateSchema.Type, personId: string): number =>
    state.teams.findIndex(team => team.includes(personId));

const without = (teams: (typeof DraftStateSchema.Type)['teams'], personIds: readonly string[]): string[][] =>
    teams.map(team => team.filter(member => !personIds.includes(member)));

const swapped = (member: string, first: string, second: string): string => {
    if (member === first) {
        return second;
    }

    return member === second ? first : member;
};

export const swapPlayers = (state: typeof DraftStateSchema.Type, first: string, second: string): typeof DraftStateSchema.Type =>
    withChange(state, { teams: state.teams.map(team => team.map(member => swapped(member, first, second))) });

export const movePlayers = (
    state: typeof DraftStateSchema.Type,
    personIds: readonly string[],
    team: number
): typeof DraftStateSchema.Type => {
    const teams = without(state.teams, personIds);

    return withChange(state, {
        teams: teams.map((members, index) => (index === team ? [members, personIds].flat() : members)),
        pending: state.pending.filter(member => !personIds.includes(member))
    });
};

const toggle = (values: readonly string[], value: string): string[] =>
    values.includes(value) ? values.filter(entry => entry !== value) : [...values, value];

export const toggleLock = (state: typeof DraftStateSchema.Type, personId: string): typeof DraftStateSchema.Type =>
    withChange(state, { locks: toggle(state.locks, personId) }, state.variant);

export const toggleKeeper = (state: typeof DraftStateSchema.Type, personId: string): typeof DraftStateSchema.Type => ({
    ...withChange(state, { keepers: toggle(state.keepers, personId) }, state.variant),
    keeperEdits: [...new Set([...(state.keeperEdits ?? []), personId])]
});

export const setColour = (state: typeof DraftStateSchema.Type, team: number, colour: string): typeof DraftStateSchema.Type => {
    if (state.colours[team] === colour) {
        return state;
    }

    const holder = state.colours.indexOf(colour);
    const current = state.colours[team] ?? colour;
    const colourAt = (index: number, entry: string): string => {
        if (index === team) {
            return colour;
        }

        return index === holder ? current : entry;
    };

    return withChange(state, { colours: state.colours.map((entry, index) => colourAt(index, entry)) }, state.variant);
};

export const undo = (state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const [previous, ...rest] = state.history;

    return isDefined(previous) ? { ...state, ...previous, history: rest, variant: -1 } : state;
};

export const pickVariant = (state: typeof DraftStateSchema.Type, variant: number): typeof DraftStateSchema.Type => {
    const teams = state.variants[variant];

    if (!isDefined(teams)) {
        return state;
    }

    const free = teams.map(members => members.filter(personId => !state.locks.includes(personId)));

    for (const personId of state.locks) {
        free[teamIndexOf(state, personId)]?.push(personId);
    }

    return withChange(state, { teams: free, pending: [] }, variant);
};

// With the votes' goalkeepers given, keepers follow them, except players the admin set by hand
export const syncRoster = (
    state: typeof DraftStateSchema.Type,
    roster: readonly string[],
    goalkeepers: readonly string[] | null = null
): typeof DraftStateSchema.Type => {
    const placed = playersOf(state);
    const left = placed.filter(personId => !roster.includes(personId));
    const joined = roster.filter(personId => !placed.includes(personId));
    const edits = state.keeperEdits ?? [];
    const keepers = isDefined(goalkeepers)
        ? roster.filter(personId => (edits.includes(personId) ? state.keepers : goalkeepers).includes(personId))
        : state.keepers;
    const isSameKeepers = keepers.length === state.keepers.length && keepers.every(personId => state.keepers.includes(personId));

    if (left.length + joined.length === 0) {
        return isSameKeepers ? state : { ...state, keepers };
    }

    return {
        ...state,
        teams: without(state.teams, left),
        pending: [...state.pending.filter(personId => !left.includes(personId)), ...joined],
        locks: state.locks.filter(personId => !left.includes(personId)),
        keepers,
        joined: [...state.joined.filter(personId => !left.includes(personId)), ...joined],
        left: [...state.left.filter(personId => !joined.includes(personId)), ...left.filter(personId => !state.joined.includes(personId))],
        variant: -1
    };
};

export const syncByAdmin = (
    state: typeof DraftStateSchema.Type,
    roster: readonly string[],
    goalkeepers: readonly string[] | null = null
): typeof DraftStateSchema.Type => {
    const synced = syncRoster(state, roster, goalkeepers);

    return synced === state ? state : { ...synced, joined: state.joined.filter(personId => roster.includes(personId)), left: state.left };
};

export const initialState = (input: {
    readonly variants: (typeof DraftStateSchema.Type)['variants'];
    readonly reasons: readonly string[];
    readonly colours: readonly string[];
    readonly keepers: readonly string[];
}): typeof DraftStateSchema.Type => ({
    teams: input.variants[0] ?? [],
    colours: input.colours,
    locks: [],
    keepers: input.keepers,
    pending: [],
    variants: input.variants,
    reasons: input.reasons,
    variant: 0,
    history: [],
    joined: [],
    left: [],
    lastTap: null
});

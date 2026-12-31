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

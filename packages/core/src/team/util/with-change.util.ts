import type { DraftStateSchema } from '@rondo/contracts';

type Snapshot = (typeof DraftStateSchema.Type)['history'][number];

const historyLimit = 5;

export const withChange = (
    state: typeof DraftStateSchema.Type,
    { roster, ...change }: Partial<Snapshot>,
    variant = -1
): typeof DraftStateSchema.Type => {
    const { teams, colours, locks, keepers, pending } = state;
    const history = [{ teams, colours, locks, keepers, pending, roster }, ...state.history].slice(0, historyLimit);
    return { ...state, ...change, variant, history };
};

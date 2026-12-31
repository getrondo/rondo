import type { DraftStateSchema } from '@rondo/contracts';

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

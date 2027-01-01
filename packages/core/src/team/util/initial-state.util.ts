import type { DraftStateSchema } from '@rondo/contracts';

export const initialState = (
    input: Pick<typeof DraftStateSchema.Type, 'variants' | 'reasons' | 'colours' | 'keepers'>
): typeof DraftStateSchema.Type => ({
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

import { withChange } from './with-change.util.ts';

import type { DraftStateSchema } from '@rondo/contracts';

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

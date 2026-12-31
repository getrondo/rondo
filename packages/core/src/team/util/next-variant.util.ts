import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { paddedColours } from '../../@generic/util/padded-colours.util.ts';
import { arranged } from '../../balance/util/arranged.util.ts';

import { teamIndexOf } from './team-index-of.util.ts';
import { withChange } from './with-change.util.ts';

import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { DraftStateSchema } from '@rondo/contracts';

export const nextVariant = (inputs: TeamInputsInterface, state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const variant = (Math.max(state.variant, 0) + 1) % Math.max(1, state.variants.length);
    const teams = state.variants[variant];

    if (!isDefined(teams)) {
        return state;
    }

    const free = teams.map(members => members.filter(personId => !state.locks.includes(personId)));

    for (const personId of state.locks) {
        free[teamIndexOf(state, personId)]?.push(personId);
    }

    const colours = paddedColours(state.colours, free.length);
    const picked = isNotEmptyArray(state.locks) ? free : arranged(free, { colours, affinities: inputs.affinities });

    return withChange(state, { teams: picked, pending: [] }, variant);
};

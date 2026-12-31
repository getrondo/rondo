import { coloursFor } from '../../balance/util/colours-for.util.ts';

import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';

// The colours of the draft, the admin's among them, stay for the same number of teams
export const coloursOf = (inputs: TeamInputsInterface, colours: readonly string[], count: number): readonly string[] =>
    colours.length === count ? colours : coloursFor(inputs.history, count);

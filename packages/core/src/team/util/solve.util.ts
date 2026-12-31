import { solveColoured } from '../../balance/util/solve-coloured.util.ts';

import { solverInputFor } from './solver-input-for.util.ts';

import type { SolverInputInterface } from '../../balance/interface/solver-input.interface.ts';
import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { DraftStateSchema } from '@rondo/contracts';

export const solve = (inputs: TeamInputsInterface, state: typeof DraftStateSchema.Type, extra: Partial<SolverInputInterface> = {}) =>
    solveColoured(solverInputFor(inputs, state, extra), { colours: state.colours, affinities: inputs.affinities });

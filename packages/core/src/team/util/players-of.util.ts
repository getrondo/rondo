import type { DraftStateSchema } from '@rondo/contracts';

export const playersOf = (state: typeof DraftStateSchema.Type): string[] => [...state.teams.flat(), ...state.pending];

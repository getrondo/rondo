import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const playersOf = (state: typeof DraftStateSchema.Type): PersonIdType[] => [...state.teams.flat(), ...state.pending];

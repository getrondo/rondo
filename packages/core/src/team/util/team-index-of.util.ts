import type { DraftStateSchema } from '@rondo/contracts';

export const teamIndexOf = (state: typeof DraftStateSchema.Type, personId: string): number =>
    state.teams.findIndex(team => team.includes(personId));

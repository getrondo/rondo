import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const teamIndexOf = (state: typeof DraftStateSchema.Type, personId: PersonIdType): number =>
    state.teams.findIndex(team => team.includes(personId));

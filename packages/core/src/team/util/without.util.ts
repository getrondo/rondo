import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const without = (teams: (typeof DraftStateSchema.Type)['teams'], personIds: readonly PersonIdType[]): PersonIdType[][] =>
    teams.map(team => team.filter(member => !personIds.includes(member)));

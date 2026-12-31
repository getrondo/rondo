import type { DraftStateSchema } from '@rondo/contracts';

export const without = (teams: (typeof DraftStateSchema.Type)['teams'], personIds: readonly string[]): string[][] =>
    teams.map(team => team.filter(member => !personIds.includes(member)));

import type { BoardViewSchema } from '@rondo/contracts';

export const teamsOf = (board: typeof BoardViewSchema.Type): readonly number[] => board.teams.map(({ ordinal }) => ordinal);

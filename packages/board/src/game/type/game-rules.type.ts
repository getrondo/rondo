import type { BoardViewSchema } from '@rondo/contracts';

export type GameRulesType = (typeof BoardViewSchema.Type)['rules'];

import type { BoardViewSchema } from '@rondo/contracts';

export type GameRules = (typeof BoardViewSchema.Type)['rules'];

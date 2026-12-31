import type { EntryBodySchema } from '@rondo/contracts';

export type PairType = (typeof EntryBodySchema.cases.goal.Type)['teams'];

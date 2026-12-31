import type { BoardViewSchema, EntryBodySchema } from '@rondo/contracts';

export type Pair = (typeof EntryBodySchema.cases.goal.Type)['teams'];
export type Field = (typeof EntryBodySchema.cases.goal.Type)['field'];
export type Entry = (typeof BoardViewSchema.Type)['entries'][number];

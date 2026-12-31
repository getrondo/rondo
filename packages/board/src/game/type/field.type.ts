import type { EntryBodySchema } from '@rondo/contracts';

export type FieldType = (typeof EntryBodySchema.cases.goal.Type)['field'];

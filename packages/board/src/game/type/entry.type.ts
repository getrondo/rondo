import type { BoardViewSchema } from '@rondo/contracts';

export type EntryType = (typeof BoardViewSchema.Type)['entries'][number];

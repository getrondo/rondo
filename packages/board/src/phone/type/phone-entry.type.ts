import type { BoardRequestSchema } from '@rondo/contracts';

export type PhoneEntryType = (typeof BoardRequestSchema.Type)['entries'][number];

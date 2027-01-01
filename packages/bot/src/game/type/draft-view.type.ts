import type { DraftSchema } from '@rondo/contracts';

export type DraftViewType = (typeof DraftSchema.cases.new.Type)['view'];

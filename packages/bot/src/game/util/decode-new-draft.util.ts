import { DraftSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const decodeNewDraft = Schema.decodeUnknownOption(DraftSchema.cases.new);

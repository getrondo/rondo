import { DraftSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const decodeGameDraft = Schema.decodeUnknownOption(DraftSchema.cases.game);

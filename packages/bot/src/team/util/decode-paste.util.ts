import { PasteSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const decodePaste = Schema.decodeUnknownOption(PasteSchema);

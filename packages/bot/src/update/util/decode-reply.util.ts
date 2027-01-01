import { TypedReplySchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const decodeReply = Schema.decodeUnknownOption(Schema.NullOr(TypedReplySchema));

import { SessionIdSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const ToolSessionIdSchema = SessionIdSchema.check(Schema.isUUID());

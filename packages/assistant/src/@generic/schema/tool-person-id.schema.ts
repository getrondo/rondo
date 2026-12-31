import { PersonIdSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const ToolPersonIdSchema = PersonIdSchema.check(Schema.isUUID());

import * as HttpApiSchema from 'effect/http-api/HttpApiSchema';
import * as Schema from 'effect/Schema';

import { ActionFailureSchema } from '../../action/schema/action-failure.schema.ts';

// The board receives the code alone, even for failures with parameters
const conflict = Schema.Union(ActionFailureSchema.members.map(member => member.fields.code));
export const BoardRefusalSchema = Schema.Union([
    Schema.Struct({ code: Schema.Literal('malformed') }).pipe(HttpApiSchema.status(400)),
    Schema.Struct({ code: Schema.Literal('open_again') }).pipe(HttpApiSchema.status(401)),
    Schema.Struct({ code: conflict }).pipe(HttpApiSchema.status(409))
]);

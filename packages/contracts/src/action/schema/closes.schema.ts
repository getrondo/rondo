import * as Schema from 'effect/Schema';

export const ClosesSchema = Schema.Struct({ pollIds: Schema.Array(Schema.String), chatIds: Schema.Array(Schema.String) });

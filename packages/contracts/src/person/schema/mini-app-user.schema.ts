import * as Schema from 'effect/Schema';

export const MiniAppUserSchema = Schema.Struct({ id: Schema.Int, language_code: Schema.optionalKey(Schema.String) });

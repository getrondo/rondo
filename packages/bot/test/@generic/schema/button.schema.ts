import * as Schema from 'effect/Schema';

export const ButtonSchema = Schema.Struct({
    text: Schema.String,
    callback_data: Schema.optionalKey(Schema.String),
    url: Schema.optionalKey(Schema.String)
});

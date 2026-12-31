import * as Schema from 'effect/Schema';

export const optionalNullable = <SchemaType extends Schema.Top>(schema: SchemaType) => Schema.optional(Schema.NullOr(schema));

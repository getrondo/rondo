import * as Schema from 'effect/Schema';

export const SourceRefIdSchema = Schema.String.pipe(Schema.brand('SourceRefId'));

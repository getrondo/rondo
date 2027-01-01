import * as Schema from 'effect/Schema';

export const PersonIdSchema = Schema.String.annotate({ expected: 'a person id' }).pipe(Schema.brand('PersonId'));

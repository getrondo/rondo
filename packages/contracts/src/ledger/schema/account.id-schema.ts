import * as Schema from 'effect/Schema';

export const AccountIdSchema = Schema.String.pipe(Schema.brand('AccountId'));

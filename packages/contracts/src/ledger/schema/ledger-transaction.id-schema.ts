import * as Schema from 'effect/Schema';

export const LedgerTransactionIdSchema = Schema.String.pipe(Schema.brand('LedgerTransactionId'));

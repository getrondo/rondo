import * as Schema from 'effect/Schema';

export const SessionIdSchema = Schema.String.annotate({ expected: 'a session id' }).pipe(Schema.brand('SessionId'));

import * as Schema from 'effect/Schema';

import { ToolSessionIdSchema } from './tool-session-id.schema.ts';

export const SessionReferenceSchema = Schema.Struct({
    sessionId: ToolSessionIdSchema.annotate({ description: 'session id from list_sessions' })
});

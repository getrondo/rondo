import * as Schema from 'effect/Schema';

// Preserve unknown slots. Removing one would change the meaning of every vote after it
export const PollOptionsSchema = Schema.Array(Schema.String);

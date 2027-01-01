import * as Schema from 'effect/Schema';

import { CommunityIdSchema } from '../../community/schema/community.id-schema.ts';
import { SessionIdSchema } from '../../session/schema/session.id-schema.ts';
import { PasteSchema } from '../../team/schema/paste.schema.ts';

const button = Schema.Union([
    Schema.Struct({ text: Schema.String, callback_data: Schema.String }),
    Schema.Struct({ text: Schema.String, web_app: Schema.Struct({ url: Schema.String }) })
]);
const screen = Schema.Struct({ text: Schema.String, keyboard: Schema.mutable(Schema.Array(Schema.mutable(Schema.Array(button)))) });
const id = Schema.NullOr(Schema.Int);

export const TypedReplySchema = Schema.Struct({
    communityId: CommunityIdSchema,
    reply: Schema.TaggedUnion({
        screen: { screen, messageId: id, revision: Schema.optional(id), clearId: Schema.optional(id) },
        teams: {
            sessionId: SessionIdSchema,
            outcome: Schema.TaggedUnion({
                placed: { notes: Schema.Array(Schema.String) },
                question: { paste: PasteSchema, version: Schema.optionalKey(Schema.Int) },
                choice: { screen }
            })
        }
    })
});

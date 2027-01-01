import * as Schema from 'effect/Schema';

import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';
import { GameSettingsSchema } from '../../session/schema/game-settings.schema.ts';
import { SessionIdSchema } from '../../session/schema/session.id-schema.ts';
import { VenueIdSchema } from '../../venue/schema/venue.id-schema.ts';

const text = Schema.NullOr(Schema.String);
const count = Schema.NullOr(Schema.Int);
const game = Schema.Struct({
    settings: Schema.optional(GameSettingsSchema),
    chosenFields: Schema.optional(Schema.Boolean),
    chosenRules: Schema.optional(Schema.Boolean),
    localDate: text,
    localTime: text,
    venueId: Schema.NullOr(VenueIdSchema),
    fields: count,
    minimum: Schema.optional(count),
    places: count,
    sized: Schema.Boolean,
    custom: Schema.Boolean,
    note: text,
    sessionId: Schema.NullOr(SessionIdSchema)
});

const screens = Schema.Union([
    Schema.Struct({
        flow: Schema.Literal('new'),
        rule: Schema.optional(Schema.Literals(['', 'l', 'm', 'g', 'd', 'w'])),
        view: Schema.Literals(['main', 'day', 'place', 'venues', 'venue_name', 'map', 'address', 'time', 'size', 'note', 'dest']),
        manual: Schema.Boolean,
        page: Schema.Int,
        ...game.fields,
        summary: text,
        notice: text,
        audience: Schema.Array(Schema.String),
        uncertain: Schema.Boolean,
        warning: text,
        targets: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, topicId: count })),
        restore: Schema.NullOr(game)
    }),
    Schema.Struct({ flow: Schema.Literal('duration'), sessionId: SessionIdSchema, match: Schema.optional(Schema.Boolean) }),
    Schema.Struct({
        flow: Schema.Literal('done'),
        sessionId: SessionIdSchema,
        created: Schema.Boolean,
        self: Schema.Boolean,
        revision: Schema.String
    }),
    Schema.Struct({
        flow: Schema.Literal('game'),
        view: Schema.Literals(['time', 'day', 'size', 'place', 'venues', 'venue_name', 'cancel', 'confirm']),
        page: Schema.Int,
        sessionId: SessionIdSchema,
        action: Schema.Unknown,
        summary: text
    }),
    Schema.Struct({
        flow: Schema.Literal('teams'),
        sessionId: SessionIdSchema,
        step: Schema.Literals(['editor', 'guest']),
        host: Schema.NullOr(Schema.Union([Schema.Literal('n'), PersonIdSchema])),
        paste: Schema.Unknown
    })
]).pipe(Schema.toTaggedUnion('flow'));

const topic = Schema.Struct({ flow: Schema.optionalKey(Schema.Never), chatId: Schema.Int });

// The topic screen predates flow. Give callers named readers without adding a tag to saved drafts
export const DraftSchema = Object.assign(Schema.Union([...screens.members, topic]), {
    cases: { ...screens.cases, topic }
});

import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { VenueKindEnum } from '../../venue/enum/venue-kind.enum.ts';

import { GroupsFileSchema } from './groups-file.schema.ts';

const strings = Schema.Array(Schema.String);
const venue = Schema.Struct({
    key: Schema.String,
    name: Schema.String,
    kind: Schema.Enum<Record<string, `${VenueKindEnum}`>>(VenueKindEnum),
    patterns: strings,
    district: Schema.optional(Schema.Int),
    lat: Schema.optional(Schema.Finite),
    lng: Schema.optional(Schema.Finite),
    indoor: Schema.optional(Schema.Boolean),
    transit: Schema.optional(Schema.String)
});

const otherChat = Schema.Struct({
    chatId: Schema.Int,
    exportDir: Schema.String,
    matchPatterns: strings,
    matchDates: Schema.optional(strings),
    ownGameDates: Schema.optional(strings)
});

const ingest = Schema.Struct({
    slug: Schema.String,
    name: Schema.String,
    timeZone: Schema.String,
    organizers: strings,
    selfAliases: strings,
    venues: Schema.Array(venue),
    teamColors: Schema.Array(Schema.Struct({ emoji: Schema.String, name: Schema.String })),
    squads: Schema.Array(Schema.Struct({ name: Schema.String, patterns: strings, contextPatterns: strings })),
    guestPatterns: Schema.optional(strings),
    gamesTopicId: Schema.optional(Schema.Int),
    otherChats: Schema.optional(
        Schema.Array(otherChat).check(Schema.makeFilter(chats => new Set(chats.map(chat => chat.chatId)).size === chats.length))
    )
});

const poll = Schema.Struct({
    question: Schema.String.check(Schema.isPattern(/^(?:[^{}]|\{(?:weekday|date|time|place|station|fields|places)\})+$/u)),
    answers: Schema.Tuple([Schema.NonEmptyString, Schema.NonEmptyString])
});

// Readers pick their own fields so a malformed template cannot hide the group links
export const CommunitySettingsSchema = Schema.Struct({
    ingest: Schema.optionalKey(ingest),
    groups: Schema.optionalKey(GroupsFileSchema.mapFields(Struct.pick(['chats']))),
    teams: Schema.optionalKey(Schema.Struct({ leadMinutes: Schema.optional(Schema.Int), showHandles: Schema.optional(Schema.Boolean) })),
    poll: Schema.optionalKey(Schema.NullOr(poll))
});

import * as Schema from 'effect/Schema';

import { CalendarDateSchema } from '../../@generic/schema/calendar-date.schema.ts';
import { ClockTimeSchema } from '../../@generic/schema/clock-time.schema.ts';
import { AliasIdSchema } from '../../person/schema/alias.id-schema.ts';
import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';
import { CancelReasonEnum } from '../../session/enum/cancel-reason.enum.ts';
import { GameSettingsSchema } from '../../session/schema/game-settings.schema.ts';
import { SessionIdSchema } from '../../session/schema/session.id-schema.ts';
import { VenueDetailsSchema } from '../../venue/schema/venue-details.schema.ts';
import { VenueIdSchema } from '../../venue/schema/venue.id-schema.ts';

import { ClosesSchema } from './closes.schema.ts';

const capacityMin = Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 99 })));
const fieldCount = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 9 }));

const strength = Schema.optional(Schema.Finite);
const player = Schema.Struct({
    personId: PersonIdSchema,
    displayName: Schema.String,
    strength,
    isGk: Schema.Boolean
});
const team = Schema.Struct({ ordinal: Schema.Int, players: Schema.Array(player), strength });

const topicId = Schema.NullOr(Schema.Int);
const noticeTarget = Schema.Struct({ chatId: Schema.String, topicId });

const noticePreview = Schema.Struct({ html: Schema.String, targets: Schema.Array(noticeTarget) });

const lineupPreview = Schema.Struct({
    text: Schema.String,
    to: Schema.Array(Schema.NullOr(Schema.String)),
    chatIds: Schema.optional(Schema.Array(Schema.String)),
    clearsResult: Schema.Boolean
});

const destination = { chatId: Schema.optional(Schema.String), topicId: Schema.optional(topicId) };

export const ActionSchema = Schema.TaggedUnion({
    create_session: {
        offered: Schema.optional(Schema.Boolean),
        settings: Schema.optional(GameSettingsSchema),
        customCapacity: Schema.optional(Schema.Boolean),
        localDate: CalendarDateSchema,
        localTime: ClockTimeSchema,
        venueId: Schema.NullOr(VenueIdSchema),
        capacityMin,
        capacityMax: Schema.NullOr(Schema.Int),
        fieldsPlanned: Schema.optional(Schema.NullOr(fieldCount)),
        title: Schema.NullOr(Schema.String),
        note: Schema.optional(Schema.NullOr(Schema.String)),
        announce: Schema.Boolean,
        ...destination
    },

    update_session: {
        reminder: Schema.optional(Schema.Boolean),
        newVenueName: Schema.optional(Schema.String),
        promotion: Schema.optional(
            Schema.Struct({
                players: Schema.Array(Schema.Struct({ personId: PersonIdSchema, displayName: Schema.String })),
                targets: Schema.Array(noticeTarget),
                where: Schema.optional(Schema.String),
                titles: Schema.optional(Schema.Array(Schema.NullOr(Schema.String)))
            })
        ),
        customCapacity: Schema.optional(Schema.Boolean),
        sessionId: SessionIdSchema,
        localDate: Schema.optional(CalendarDateSchema),
        localTime: Schema.optional(ClockTimeSchema),
        venueId: Schema.optional(Schema.NullOr(VenueIdSchema)),
        capacityMin,
        capacityMax: Schema.optional(Schema.NullOr(Schema.Int)),
        fieldsPlanned: Schema.optional(Schema.NullOr(fieldCount)),
        seen: Schema.optional(
            Schema.Struct({
                occupied: Schema.optional(Schema.Int),
                customCapacity: Schema.optional(Schema.Boolean),
                capacityMin: Schema.NullOr(Schema.Int),
                capacityMax: Schema.NullOr(Schema.Int)
            })
        ),
        notify: Schema.Boolean,
        preview: Schema.optional(noticePreview)
    },

    cancel_session: {
        sessionId: SessionIdSchema,
        reason: Schema.Enum(CancelReasonEnum),
        notify: Schema.Boolean,
        preview: Schema.optional(noticePreview),
        closes: Schema.optional(ClosesSchema)
    },

    announce_session: {
        sessionId: SessionIdSchema,
        note: Schema.optional(Schema.NullOr(Schema.String)),
        ...destination
    },

    delete_session: {
        sessionId: SessionIdSchema,
        isClosure: Schema.optional(Schema.Boolean),
        closes: Schema.optional(ClosesSchema)
    },

    close_poll: { sessionId: SessionIdSchema, closes: Schema.optional(ClosesSchema) },

    forward_poll: {
        sessionId: SessionIdSchema,
        chatId: Schema.String,
        topicId: Schema.optional(topicId),
        resend: Schema.optional(Schema.String),
        pollId: Schema.optional(Schema.String)
    },

    publish_teams: {
        sessionId: SessionIdSchema,
        teams: Schema.Array(team),
        version: Schema.Int,
        fingerprint: Schema.String,
        preview: lineupPreview
    },

    merge_people: { fromPersonId: PersonIdSchema, intoPersonId: PersonIdSchema },

    link_alias: { aliasId: AliasIdSchema, personId: PersonIdSchema },

    unlink_alias: { aliasId: AliasIdSchema },

    rename_person: { personId: PersonIdSchema, displayName: Schema.String },

    grant_admin: { personId: PersonIdSchema },

    set_rating: {
        personId: PersonIdSchema,
        level: Schema.Finite.check(Schema.isBetween({ minimum: 1, maximum: 10 }))
    },

    create_person: { displayName: Schema.NonEmptyString },

    create_venue: {
        name: Schema.NonEmptyString,
        sessionId: Schema.optional(Schema.NullOr(SessionIdSchema)),
        ...VenueDetailsSchema.fields
    },

    update_venue: {
        venueId: VenueIdSchema,
        name: Schema.optional(Schema.NonEmptyString),
        alias: Schema.optional(Schema.NonEmptyString),
        active: Schema.optional(Schema.Boolean),
        ...VenueDetailsSchema.fields
    }
});

import * as Schema from 'effect/Schema';

import type { Locale } from '../i18n/locale';
import type { GroupTarget } from '../interface/group-target.interface';
import type * as Option from 'effect/Option';

export interface ActionContext {
    readonly communityId: string;
    readonly timezone: string;
    readonly group: Option.Option<GroupTarget>;
    readonly groupLocale: Locale;
    readonly actorPersonId: string | null;
    readonly requester?: bigint;
}

const LocalDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u));
const LocalTime = Schema.String.check(Schema.isPattern(/^\d{2}:\d{2}$/u));
const FieldCount = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 9 }));
const CancelReason = Schema.Literals(['weather', 'low_turnout', 'venue', 'holiday', 'organizer', 'other']);

const TeamPlayer = Schema.Struct({
    personId: Schema.String,
    displayName: Schema.String,
    strength: Schema.optional(Schema.Finite),
    isGk: Schema.Boolean
});
const Team = Schema.Struct({ ordinal: Schema.Int, players: Schema.Array(TeamPlayer), strength: Schema.optional(Schema.Finite) });

const NoticeTarget = Schema.Struct({ chatId: Schema.String, topicId: Schema.NullOr(Schema.Int) });

const NoticePreview = Schema.Struct({ html: Schema.String, targets: Schema.Array(NoticeTarget) });

// What a closure reaches: the open polls of the game and every group one of them is in
export const ClosesSchema = Schema.Struct({ pollIds: Schema.Array(Schema.String), chatIds: Schema.Array(Schema.String) });

export type Closes = typeof ClosesSchema.Type;

const CreateSessionAction = Schema.TaggedStruct('create_session', {
    localDate: LocalDate,
    localTime: LocalTime,
    venueId: Schema.NullOr(Schema.String),
    capacityMin: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 99 }))),
    capacityMax: Schema.NullOr(Schema.Int),
    fieldsPlanned: Schema.optional(Schema.NullOr(FieldCount)),
    title: Schema.NullOr(Schema.String),
    note: Schema.optional(Schema.NullOr(Schema.String)),
    announce: Schema.Boolean,
    chatId: Schema.optional(Schema.String),
    topicId: Schema.optional(Schema.NullOr(Schema.Int))
});

const UpdateSessionAction = Schema.TaggedStruct('update_session', {
    sessionId: Schema.String,
    localDate: Schema.optional(LocalDate),
    localTime: Schema.optional(LocalTime),
    venueId: Schema.optional(Schema.NullOr(Schema.String)),
    capacityMin: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 99 }))),
    capacityMax: Schema.optional(Schema.NullOr(Schema.Int)),
    fieldsPlanned: Schema.optional(Schema.NullOr(FieldCount)),
    seen: Schema.optional(Schema.Struct({ capacityMin: Schema.NullOr(Schema.Int), capacityMax: Schema.NullOr(Schema.Int) })),
    notify: Schema.Boolean,
    preview: Schema.optional(NoticePreview)
});

const CancelSessionAction = Schema.TaggedStruct('cancel_session', {
    sessionId: Schema.String,
    reason: CancelReason,
    notify: Schema.Boolean,
    preview: Schema.optional(NoticePreview),
    closes: Schema.optional(ClosesSchema)
});

const AnnounceSessionAction = Schema.TaggedStruct('announce_session', {
    sessionId: Schema.String,
    note: Schema.optional(Schema.NullOr(Schema.String)),
    chatId: Schema.optional(Schema.String),
    topicId: Schema.optional(Schema.NullOr(Schema.Int))
});

const DeleteSessionAction = Schema.TaggedStruct('delete_session', {
    sessionId: Schema.String,
    isClosure: Schema.optional(Schema.Boolean),
    closes: Schema.optional(ClosesSchema)
});

const ClosePollAction = Schema.TaggedStruct('close_poll', { sessionId: Schema.String, closes: Schema.optional(ClosesSchema) });

const ForwardPollAction = Schema.TaggedStruct('forward_poll', {
    sessionId: Schema.String,
    chatId: Schema.String,
    topicId: Schema.optional(Schema.NullOr(Schema.Int)),
    resend: Schema.optional(Schema.String),
    pollId: Schema.optional(Schema.String)
});

const PublishTeamsAction = Schema.TaggedStruct('publish_teams', {
    sessionId: Schema.String,
    teams: Schema.Array(Team),
    version: Schema.Int,
    fingerprint: Schema.String,
    preview: Schema.Struct({
        text: Schema.String,
        to: Schema.Array(Schema.NullOr(Schema.String)),
        chatIds: Schema.optional(Schema.Array(Schema.String)),
        clearsResult: Schema.Boolean
    })
});

const MergePeopleAction = Schema.TaggedStruct('merge_people', { fromPersonId: Schema.String, intoPersonId: Schema.String });

const LinkAliasAction = Schema.TaggedStruct('link_alias', { aliasId: Schema.String, personId: Schema.String });

const UnlinkAliasAction = Schema.TaggedStruct('unlink_alias', { aliasId: Schema.String });

const RenamePersonAction = Schema.TaggedStruct('rename_person', { personId: Schema.String, displayName: Schema.String });

const GrantAdminAction = Schema.TaggedStruct('grant_admin', { personId: Schema.String });

const SetRatingAction = Schema.TaggedStruct('set_rating', {
    personId: Schema.String,
    level: Schema.Finite.check(Schema.isBetween({ minimum: 1, maximum: 10 }))
});

const CreatePersonAction = Schema.TaggedStruct('create_person', { displayName: Schema.NonEmptyString });

const venueDetails = {
    shortName: Schema.optional(Schema.NonEmptyString),
    station: Schema.optional(Schema.NonEmptyString),
    address: Schema.optional(Schema.String),
    district: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 23 }))),
    indoor: Schema.optional(Schema.Boolean)
};

const CreateVenueAction = Schema.TaggedStruct('create_venue', {
    name: Schema.NonEmptyString,
    sessionId: Schema.optional(Schema.NullOr(Schema.String)),
    ...venueDetails
});

const UpdateVenueAction = Schema.TaggedStruct('update_venue', {
    venueId: Schema.String,
    name: Schema.optional(Schema.NonEmptyString),
    alias: Schema.optional(Schema.NonEmptyString),
    active: Schema.optional(Schema.Boolean),
    ...venueDetails
});

export const ActionSchema = Schema.Union([
    CreateSessionAction,
    UpdateSessionAction,
    CancelSessionAction,
    AnnounceSessionAction,
    ForwardPollAction,
    DeleteSessionAction,
    ClosePollAction,
    PublishTeamsAction,
    MergePeopleAction,
    LinkAliasAction,
    UnlinkAliasAction,
    RenamePersonAction,
    GrantAdminAction,
    SetRatingAction,
    CreatePersonAction,
    CreateVenueAction,
    UpdateVenueAction
]);

export type Action = typeof ActionSchema.Type;

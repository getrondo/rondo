import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { type SessionIdType, ActionSchema, ClockTimeSchema, VenueDetailsSchema, VenueIdSchema } from '@rondo/contracts';
import {
    ActionSummaryService,
    GameRulesService,
    instantOf,
    minimumOf,
    ActionService,
    NoticePreviewService,
    CommunityService,
    SessionService,
    TelegramAccountService,
    TeamService
} from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { IsoDateSchema } from '../../@generic/schema/iso-date.schema.ts';
import { SessionReferenceSchema } from '../../@generic/schema/session-reference.schema.ts';
import { ToolPersonIdSchema } from '../../@generic/schema/tool-person-id.schema.ts';
import { ToolSessionIdSchema } from '../../@generic/schema/tool-session-id.schema.ts';
import { optionalNullable } from '../../@generic/util/optional-nullable.util.ts';
import { knownDetails } from '../mapper/known-details.mapper.ts';

import type { ToolScopeInterface } from '../../@generic/interface/tool-scope.interface.ts';

// The tool can supply empty labels. knownDetails drops them before proposing an action
const venueFields = {
    shortName: optionalNullable(Schema.String.annotate({ description: 'name shown in polls' })),
    station: optionalNullable(Schema.String.annotate({ description: 'nearest station as shown in polls' })),
    address: optionalNullable(Schema.String),
    district: optionalNullable(VenueDetailsSchema.fields.district.schema.members[0]),
    indoor: optionalNullable(Schema.Boolean)
};

const venueIdInput = VenueIdSchema.check(Schema.isUUID());
const aliasIdInput = ActionSchema.cases.link_alias.fields.aliasId.check(Schema.isUUID());
const LocalTime = ClockTimeSchema.annotate({ description: 'local time HH:MM, 24h' });

// The gateway receives one flat enum. Schema.Enum would emit a titled branch per reason
const reasonInput = Schema.Literals(Object.values(ActionSchema.cases.cancel_session.fields.reason.enums));
const create = ActionSchema.cases.create_session.fields;
const update = ActionSchema.cases.update_session.fields;
const capacityMaxInput = optionalNullable(Schema.required(create.capacityMin));
const PollNote = Schema.String.annotate({ description: 'extra last line of the poll, only in the words of the admin' });

export class ToolProposalService extends Context.Service<ToolProposalService>()('@rondo/assistant/ToolProposalService', {
    make: Effect.gen(function* () {
        const communityService = yield* CommunityService;
        const actionService = yield* ActionService;
        const noticePreviewService = yield* NoticePreviewService;
        const actionSummaryService = yield* ActionSummaryService;
        const teamService = yield* TeamService;
        const telegramAccountService = yield* TelegramAccountService;
        const sessionService = yield* SessionService;
        const gameRules = yield* GameRulesService;

        // Freeze the limits and the destination before the admin sees the proposal
        const prepare = Effect.fn('ToolProposalService.prepare')(function* (
            action: typeof ActionSchema.Type,
            { communityId, tgUserId }: ToolScopeInterface
        ) {
            if (action._tag === 'update_session' && (isDefined(action.capacityMin) || Predicate.isNotUndefined(action.capacityMax))) {
                return { ...action, customCapacity: true };
            }
            const isPoll = action._tag === 'announce_session' || (action._tag === 'create_session' && action.announce);
            if (!isPoll) {
                return action;
            }
            const main = yield* communityService.mainGroupOf(communityId);

            // Without a group now, a group switched on before the ✅ must not receive it
            return Option.isSome(main)
                ? { ...action, chatId: String(main.value.chatId), topicId: main.value.topicId }
                : { ...action, chatId: String(tgUserId) };
        });

        const propose = Effect.fn('ToolProposalService.propose')(function* (
            scope: ToolScopeInterface,
            requested: typeof ActionSchema.Type
        ) {
            yield* actionService.requireScope(requested, scope.communityId);
            const prepared = yield* prepare(requested, scope);
            const action = yield* noticePreviewService.withNotice(prepared, {
                communityId: scope.communityId,
                timezone: scope.timezone,
                group: yield* communityService.mainGroupOf(scope.communityId),
                groupLocale: yield* communityService.groupLocaleOf(scope.communityId),
                requester: scope.tgUserId
            });
            yield* Schema.encodeEffect(ActionSchema, { onExcessProperty: 'error' })(action);
            const summary = yield* actionSummaryService.describe(action, scope.locale, scope.communityId);
            scope.proposals.push({ action, summary });

            return { status: 'awaiting_admin_confirmation', summary };
        });

        const proposeTeams = Effect.fn('ToolProposalService.proposeTeams')(function* (
            scope: ToolScopeInterface,
            input: { readonly sessionId: SessionIdType; readonly teamCount: number }
        ) {
            yield* sessionService.require(scope.communityId, input.sessionId);
            const action = yield* teamService.propose({
                ...input,
                communityId: scope.communityId,
                teams: null,
                locale: yield* communityService.groupLocaleOf(scope.communityId),
                privateChatId: Number(scope.tgUserId),
                fallback: yield* communityService.mainGroupOf(scope.communityId),
                actorPersonId: yield* telegramAccountService.personIdOf(scope.tgUserId)
            });

            return yield* propose(scope, action);
        });

        const tools = (scope: ToolScopeInterface) => ({
            propose_create_session: scope.tool({
                description:
                    'Propose a new game. Omit capacityMin and capacityMax to use the usual size. Set capacityMax to null for no limit. announce=true posts the poll and player list after confirmation.',
                inputSchema: Schema.Struct({
                    localDate: IsoDateSchema,
                    localTime: LocalTime,
                    venueId: optionalNullable(venueIdInput),
                    capacityMin: create.capacityMin,
                    capacityMax: capacityMaxInput,
                    fieldsPlanned: create.fieldsPlanned,
                    title: optionalNullable(Schema.String),
                    note: optionalNullable(PollNote),
                    announce: create.announce
                }),
                execute: input =>
                    Effect.gen(function* () {
                        const venueId = input.venueId ?? null;
                        const { communityId, timezone } = scope;
                        const { fields, ...settings } = yield* gameRules.defaults({ ...input, communityId, venueId, timezone });
                        const fieldsPlanned = input.fieldsPlanned ?? fields;
                        const size = yield* gameRules.sizeForFields({
                            communityId,
                            venueId,
                            fields: fieldsPlanned,
                            startsAt: instantOf(input.localDate, input.localTime, timezone)
                        });
                        const suggested = isDefined(size.places) ? Math.max(size.places, input.capacityMin ?? 0) : null;
                        const capacityMax = Predicate.isUndefined(input.capacityMax) ? suggested : input.capacityMax;
                        return yield* propose(scope, {
                            _tag: 'create_session',
                            ...input,
                            venueId,
                            settings,
                            customCapacity: isDefined(input.capacityMin) || Predicate.isNotUndefined(input.capacityMax),
                            capacityMin: minimumOf(input.capacityMin ?? size.minimum, capacityMax, fieldsPlanned),
                            capacityMax,
                            fieldsPlanned,
                            title: input.title ?? null
                        });
                    })
            }),
            propose_update_session: scope.tool({
                description:
                    'Propose rescheduling or moving a game (date, time, venue, capacity, number of fields). notify=true posts the change in the group and mentions signed-up players.',
                inputSchema: Schema.Struct({
                    sessionId: ToolSessionIdSchema,
                    localDate: optionalNullable(IsoDateSchema),
                    localTime: optionalNullable(LocalTime),
                    venueId: optionalNullable(venueIdInput),
                    capacityMin: update.capacityMin,
                    capacityMax: capacityMaxInput,
                    fieldsPlanned: update.fieldsPlanned,
                    notify: update.notify
                }),
                execute: input =>
                    propose(scope, {
                        _tag: 'update_session',
                        sessionId: input.sessionId,
                        notify: input.notify,
                        ...(isDefined(input.localDate) ? { localDate: input.localDate } : {}),
                        ...(isDefined(input.localTime) ? { localTime: input.localTime } : {}),
                        ...(Predicate.isNotUndefined(input.venueId) ? { venueId: input.venueId } : {}),
                        ...(isDefined(input.capacityMin) ? { capacityMin: input.capacityMin } : {}),
                        ...(Predicate.isNotUndefined(input.capacityMax) ? { capacityMax: input.capacityMax } : {}),
                        ...(Predicate.isNotUndefined(input.fieldsPlanned) ? { fieldsPlanned: input.fieldsPlanned } : {})
                    })
            }),
            propose_cancel_session: scope.tool({
                description: 'Propose cancelling a game with a reason. notify=true posts it in the group.',
                inputSchema: Schema.Struct({
                    sessionId: ToolSessionIdSchema,
                    reason: reasonInput,
                    notify: ActionSchema.cases.cancel_session.fields.notify
                }),
                execute: input => propose(scope, { _tag: 'cancel_session', ...input })
            }),
            propose_announce_session: scope.tool({
                description: 'Propose posting the sign-up poll for an existing game in the group.',
                inputSchema: Schema.Struct({ ...SessionReferenceSchema.fields, note: optionalNullable(PollNote) }),
                execute: input => propose(scope, { _tag: 'announce_session', ...input })
            }),
            propose_publish_teams: scope.tool({
                description:
                    'Make teams for the players signed in for a game, the same way as the team editor, and propose posting them where the poll is. Never tell anyone about levels.',
                inputSchema: Schema.Struct({
                    sessionId: ToolSessionIdSchema,
                    teamCount: Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: 4 }))
                }),
                execute: input => proposeTeams(scope, input)
            }),
            propose_link_alias: scope.tool({
                description: 'Propose linking a line-up nickname (aliasId) to a player. Can be undone with propose_unlink_alias.',
                inputSchema: Schema.Struct({ aliasId: aliasIdInput, personId: ToolPersonIdSchema }),
                execute: input => propose(scope, { _tag: 'link_alias', ...input })
            }),
            propose_unlink_alias: scope.tool({
                description: 'Propose undoing the link between a line-up nickname and a player.',
                inputSchema: Schema.Struct({ aliasId: aliasIdInput }),
                execute: input => propose(scope, { _tag: 'unlink_alias', ...input })
            }),
            propose_rename_person: scope.tool({
                description: 'Propose changing the display name of a player.',
                inputSchema: Schema.Struct({ personId: ToolPersonIdSchema, displayName: Schema.String }),
                execute: input => propose(scope, { _tag: 'rename_person', ...input })
            }),
            propose_grant_admin: scope.tool({
                description:
                    'Propose making a player an admin (organizer) of the community. They must have written to the bot or the group before.',
                inputSchema: Schema.Struct({ personId: ToolPersonIdSchema }),
                execute: input => propose(scope, { _tag: 'grant_admin', ...input })
            }),
            propose_create_person: scope.tool({
                description: 'Propose adding a player who has no Telegram. Search first; people on Telegram are added automatically.',
                inputSchema: Schema.Struct({ displayName: ActionSchema.cases.create_person.fields.displayName }),
                execute: input => propose(scope, { _tag: 'create_person', ...input })
            }),
            propose_create_venue: scope.tool({
                description: 'Propose adding a venue (football field). Check list_venues first.',
                inputSchema: Schema.Struct({ name: ActionSchema.cases.create_venue.fields.name, ...venueFields }),
                execute: ({ name, ...details }) => propose(scope, { _tag: 'create_venue', name, ...knownDetails(details) })
            }),
            propose_update_venue: scope.tool({
                description:
                    'Propose changing a venue: name, short name and station shown in polls, alias used in chat, address, Vienna district, indoor, or active=false to stop using it.',
                inputSchema: Schema.Struct({
                    venueId: venueIdInput,
                    name: optionalNullable(Schema.String),
                    alias: optionalNullable(Schema.String),
                    active: optionalNullable(Schema.Boolean),
                    ...venueFields
                }),
                execute: ({ venueId, name, alias, active, ...details }) =>
                    propose(scope, {
                        _tag: 'update_venue',
                        venueId,
                        ...knownDetails(details),
                        ...(isNotEmptyString(name) ? { name } : {}),
                        ...(isNotEmptyString(alias) ? { alias } : {}),
                        ...(isDefined(active) ? { active } : {})
                    })
            }),
            propose_set_level: scope.tool({
                description: 'Propose setting a confidential player level from 1 (weak) to 10 (strong), used for team balancing.',
                inputSchema: Schema.Struct({
                    personId: ToolPersonIdSchema,
                    level: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 }))
                }),
                execute: input => propose(scope, { _tag: 'set_rating', ...input })
            })
        });

        return { tools };
    })
}) {
    static readonly layer = Layer.effect(ToolProposalService, ToolProposalService.make);
}

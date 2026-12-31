import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { DbService } from '@rondo/db';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { instantToLocalDate } from '../@generic/util/instant-to-local-date.util.ts';
import { AliasLinkService } from '../alias/service/alias-link.service.ts';
import { AccessService } from '../community/service/access.service.ts';
import { CommunityService } from '../community/service/community.service.ts';
import { previewedTargets, requirePreviewed } from '../notify/notice-preview.ts';
import { PersonMergeService } from '../person/service/person-merge.service.ts';
import { PersonService } from '../person/service/person.service.ts';
import { NoticeService } from '../schedule/service/notice.service.ts';
import { ScheduleService } from '../schedule/service/schedule.service.ts';
import { SessionDeletionService } from '../schedule/service/session-deletion.service.ts';
import { SessionService } from '../session/service/session.service.ts';
import { instantOf } from '../session/util/instant-of.util.ts';
import { localTimeOf } from '../session/util/local-time-of.util.ts';
import { PollAudienceService } from '../signup/service/poll-audience.service.ts';
import { PollClosureService } from '../signup/service/poll-closure.service.ts';
import { PollService } from '../signup/service/poll.service.ts';
import { TeamPreferenceService } from '../team/service/team-preference.service.ts';
import { TeamService } from '../team/service/team.service.ts';
import { VenueService } from '../venue/service/venue.service.ts';

import type { ApprovalType } from '../chat/type/approval.type.ts';
import type { ActionContext } from './action.model.ts';
import type { ActionResultSchema, ActionSchema } from '@rondo/contracts';

interface Decision {
    readonly approval: Extract<ApprovalType, { _tag: 'approver' }>;
    readonly summary: string;
}

const requireGroup = (context: ActionContext) =>
    Option.isSome(context.group)
        ? Effect.succeed(context.group.value)
        : Effect.fail(ActionFailedError.make({ failure: { code: 'no_group' } }));

interface Destination {
    readonly chatId?: string | undefined;
    readonly topicId?: number | null | undefined;
}

// A previewed destination is checked against the current links and never swapped for another chat
const linkedTarget = Effect.fn('Core.linkedTarget')(function* (context: ActionContext, destination: Destination, requester?: bigint) {
    const communityService = yield* CommunityService;

    const { chatId, topicId } = destination;

    if (!isDefined(chatId)) {
        return yield* requireGroup(context);
    }

    if (isDefined(requester) && chatId === String(requester)) {
        return { chatId: requester, topicId: null };
    }

    const chats = yield* communityService.linkedChatsOf(context.communityId);
    const found = chats.find(chat => String(chat.chatId) === chatId);

    if (!isDefined(found)) {
        return yield* ActionFailedError.make({ failure: { code: 'chat_not_linked' } });
    }

    if (!found.isPosting) {
        return yield* ActionFailedError.make({ failure: { code: 'group_off' } });
    }

    if (!Predicate.isUndefined(topicId) && found.topicId !== topicId) {
        return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
    }

    return { chatId: found.chatId, topicId: found.topicId };
});

type ExecutionResult = Exclude<typeof ActionResultSchema.Type, { readonly failure: unknown } | { readonly told: true }>;

const asResult = Effect.map((value: ExecutionResult): ExecutionResult => value);

const createFrom = Effect.fn('Core.createFrom')(function* (
    action: typeof ActionSchema.cases.create_session.Type,
    { communityId, timezone, actorPersonId }: ActionContext
) {
    const db = yield* DbService;
    const sessions = yield* SessionService;

    return yield* db.withCommunityLock(
        { id: communityId },
        Effect.gen(function* () {
            const existing = yield* sessions.findSameGame({ ...action, communityId, timezone });

            if (Option.isSome(existing)) {
                return yield* ActionFailedError.make({ failure: { code: 'game_exists', sessionId: existing.value } });
            }

            return yield* sessions.create({ ...action, communityId, timezone, actorPersonId });
        })
    );
});

const executeAction = Effect.fn('Core.executeAction')(function* (
    action: Exclude<typeof ActionSchema.Type, { _tag: 'announce_session' }>,
    context: ActionContext,
    { approval }: Pick<Decision, 'approval'>
) {
    const { execute } = yield* TeamService;
    const { setSeedRating } = yield* TeamPreferenceService;
    const noticeService = yield* NoticeService;
    const scheduleService = yield* ScheduleService;
    const { deleteGame } = yield* SessionDeletionService;
    const pollAudienceService = yield* PollAudienceService;
    const pollClosureService = yield* PollClosureService;
    const { linkAlias, unlinkAlias } = yield* AliasLinkService;
    const accessService = yield* AccessService;
    const { merge } = yield* PersonMergeService;
    const { rename, create } = yield* PersonService;
    const sessions = yield* SessionService;
    const venueService = yield* VenueService;

    const { actorPersonId, communityId, groupLocale: locale } = context;
    const notify = (notice: Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>) =>
        notice.notify && isDefined(notice.preview)
            ? noticeService.deliver({ approval, locale, html: notice.preview.html, targets: previewedTargets(notice) })
            : Effect.void;

    switch (action._tag) {
        case 'create_session': {
            const sessionId = yield* createFrom(action, context);

            return { sessionId } satisfies ExecutionResult;
        }
        case 'update_session': {
            return yield* Effect.gen(function* () {
                yield* requirePreviewed(action, context);
                const before = yield* sessions.require(communityId, action.sessionId);
                yield* scheduleService.update({ before, patch: action, timezone: context.timezone, actorPersonId });
                yield* notify(action);

                return { sessionId: action.sessionId };
            }).pipe(asResult);
        }
        case 'cancel_session': {
            return yield* Effect.gen(function* () {
                yield* requirePreviewed(action, context);
                const target = yield* sessions.require(communityId, action.sessionId);
                yield* sessions.cancel(target, action.reason, actorPersonId);
                const kept = yield* pollClosureService.close(target.id, { ...approval, closes: action.closes });
                yield* notify(action);

                return { sessionId: action.sessionId, ...(isNotEmptyString(kept) ? { openIn: kept } : {}) };
            }).pipe(asResult);
        }
        case 'publish_teams': {
            return yield* execute(action, {
                communityId,
                locale,
                actorPersonId,
                approval,
                privateChatId: isDefined(context.requester) ? Number(context.requester) : null,
                fallback: context.group
            }).pipe(Effect.as({ sessionId: action.sessionId }), asResult);
        }
        case 'delete_session': {
            const now = yield* DateTime.nowAsDate;

            return yield* deleteGame({
                communityId,
                sessionId: action.sessionId,
                today: instantToLocalDate(now, context.timezone),
                actorPersonId,
                approval: { ...approval, closes: action.closes, isClosure: action.isClosure }
            }).pipe(Effect.as({ sessionId: action.sessionId }), asResult);
        }
        case 'close_poll': {
            yield* pollClosureService.requireClosed(action.sessionId, { ...approval, closes: action.closes, isClosure: true });

            return { sessionId: action.sessionId };
        }
        case 'forward_poll': {
            return yield* Effect.gen(function* () {
                const target = yield* linkedTarget(context, { chatId: action.chatId, topicId: action.topicId }, context.requester);
                return yield* pollAudienceService.forward(action.sessionId, target, {
                    resend: action.resend ?? null,
                    pollId: action.pollId,
                    approval
                });
            }).pipe(asResult);
        }
        case 'merge_people': {
            return yield* merge({ ...action, communityId, actorPersonId, decidedBy: approval.tgUserId }).pipe(
                Effect.as({ personId: action.intoPersonId }),
                asResult
            );
        }
        case 'link_alias': {
            return yield* linkAlias({ ...action, communityId, actorPersonId }).pipe(Effect.as({ personId: action.personId }), asResult);
        }
        case 'unlink_alias': {
            return yield* unlinkAlias({ ...action, communityId, actorPersonId }).pipe(Effect.as({ aliasId: action.aliasId }), asResult);
        }
        case 'rename_person': {
            return yield* rename({ ...action, communityId, actorPersonId }).pipe(Effect.as({ personId: action.personId }), asResult);
        }
        case 'grant_admin': {
            return yield* accessService
                .grant({ communityId, personId: action.personId, grantedBy: actorPersonId })
                .pipe(Effect.as({ personId: action.personId }), asResult);
        }
        case 'set_rating': {
            return yield* setSeedRating({ ...action, communityId, actorPersonId }).pipe(Effect.as({ personId: action.personId }), asResult);
        }
        case 'create_person': {
            const personId = yield* create({ displayName: action.displayName, communityId, actorPersonId });

            return { personId } satisfies ExecutionResult;
        }
        case 'create_venue': {
            const { _tag, ...details } = action;
            const venueId = yield* venueService.create({ ...details, communityId, actorPersonId });

            return { venueId } satisfies ExecutionResult;
        }
        case 'update_venue': {
            const { _tag, venueId, ...patch } = action;
            yield* venueService.update({ communityId, venueId, patch, actorPersonId });

            return { venueId } satisfies ExecutionResult;
        }
        default: {
            return yield* Effect.die(new Error('unknown action'));
        }
    }
});

const peopleIn = (action: typeof ActionSchema.Type): readonly string[] => {
    if (action._tag === 'merge_people') {
        return [action.fromPersonId, action.intoPersonId];
    }

    return 'personId' in action ? [action.personId] : [];
};

export const requireActionScope = Effect.fn('Core.requireActionScope')(function* (action: typeof ActionSchema.Type, communityId: string) {
    const { requireAlias } = yield* AliasLinkService;
    const personService = yield* PersonService;
    const sessions = yield* SessionService;
    const venueService = yield* VenueService;

    if (!(yield* personService.belongTo(communityId, peopleIn(action)))) {
        return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
    }

    if ('sessionId' in action && isDefined(action.sessionId)) {
        yield* sessions.require(communityId, action.sessionId);
    }

    if ('aliasId' in action) {
        yield* requireAlias(communityId, action.aliasId);
    }

    if ('venueId' in action && isDefined(action.venueId)) {
        const found = yield* venueService.require(communityId, action.venueId);

        if (action._tag !== 'update_venue' && found.status !== 'active') {
            return yield* ActionFailedError.make({ failure: { code: 'venue_unused' } });
        }
    }

    return action;
});

// A request to the approver ends with the kick-off that is planned now
export const kickoffOf = Effect.fn('Core.kickoffOf')(function* (action: typeof ActionSchema.Type, context: ActionContext) {
    const sessions = yield* SessionService;

    if (action._tag === 'create_session') {
        return instantOf(action.localDate, action.localTime, context.timezone);
    }

    return 'sessionId' in action && isDefined(action.sessionId)
        ? (yield* sessions.require(context.communityId, action.sessionId)).startsAt
        : null;
});

const plannedKickoff = Effect.fn('Core.plannedKickoff')(function* (action: typeof ActionSchema.Type, communityId: string) {
    const sessions = yield* SessionService;

    if (action._tag === 'create_session') {
        return Option.some({ localDate: action.localDate, localTime: action.localTime });
    }

    if (action._tag === 'announce_session') {
        const stored = yield* sessions.require(communityId, action.sessionId);

        return Option.some({ localDate: stored.localDate, localTime: stored.localTime });
    }

    if (action._tag !== 'update_session' || (!isDefined(action.localDate) && !isDefined(action.localTime))) {
        return Option.none<{ readonly localDate: string; readonly localTime: string }>();
    }

    const before = yield* sessions.require(communityId, action.sessionId);

    return Option.some({ localDate: action.localDate ?? before.localDate, localTime: action.localTime ?? before.localTime });
});

const requireKickoff = Effect.fn('Core.requireKickoff')(function* (action: typeof ActionSchema.Type, context: ActionContext) {
    const planned = yield* plannedKickoff(action, context.communityId);

    if (Option.isNone(planned)) {
        return action;
    }

    const { localDate, localTime } = planned.value;
    const startsAt = instantOf(localDate, localTime, context.timezone);

    if (localTimeOf(startsAt, context.timezone) !== localTime || instantToLocalDate(startsAt, context.timezone) !== localDate) {
        return yield* ActionFailedError.make({ failure: { code: 'no_such_time' } });
    }

    if (startsAt.getTime() <= (yield* DateTime.nowAsDate).getTime()) {
        return yield* ActionFailedError.make({ failure: { code: 'time_passed' } });
    }

    return action;
});

export const runAdminAction = Effect.fn('Core.runAdminAction')(function* <Failure, Requirements>(
    tgUserId: bigint,
    action: typeof ActionSchema.Type,
    context: ActionContext,
    decision: Decision & { readonly settle: (result: ExecutionResult) => Effect.Effect<void, Failure, Requirements> }
) {
    const pollService = yield* PollService;
    const accessService = yield* AccessService;

    const { approval, summary, settle } = decision;

    if (!(yield* accessService.isAdminOf(tgUserId, context.communityId))) {
        return yield* ActionFailedError.make({ failure: { code: 'not_admin' } });
    }

    yield* requireActionScope(action, context.communityId);
    yield* requireKickoff(action, context);

    if ('chatId' in action && isDefined(action.chatId)) {
        yield* linkedTarget(context, action, tgUserId);
    }

    if (action._tag === 'announce_session' || (action._tag === 'create_session' && action.announce)) {
        const group = yield* linkedTarget(context, action, tgUserId);
        const prepare = action._tag === 'create_session' ? createFrom(action, context) : Effect.succeed(action.sessionId);

        const { communityId } = context;
        return yield* pollService.publish({ communityId, group, approval, note: action.note, approvedSummary: summary, prepare, settle });
    }

    const result = yield* executeAction(action, context, decision);
    yield* settle(result);

    return result;
});

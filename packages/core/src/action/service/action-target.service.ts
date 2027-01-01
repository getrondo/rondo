import { isDefined } from '@rnw-community/shared';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { CommunityService } from '../../community/service/community.service.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { instantOf } from '../../session/util/instant-of.util.ts';
import { localTimeOf } from '../../session/util/local-time-of.util.ts';

import type { ActionContextInterface } from '../interface/action-context.interface.ts';
import type { CommunityIdType, ActionSchema } from '@rondo/contracts';

type Place = Pick<ActionContextInterface, 'communityId' | 'group'>;

const noticeChats = (action: Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>): readonly string[] =>
    action.notify ? (action.preview?.targets.map(({ chatId }) => chatId) ?? []) : [];

const pollChat = (chatId: string | undefined, { group }: Place): readonly string[] =>
    isDefined(chatId) ? [chatId] : Option.toArray(group).map(target => String(target.chatId));

interface Destination {
    readonly chatId?: string | undefined;
    readonly topicId?: number | null | undefined;
}

export class ActionTargetService extends Context.Service<ActionTargetService>()('@rondo/core/ActionTargetService', {
    make: Effect.gen(function* () {
        const pollPostService = yield* PollPostService;
        const communityService = yield* CommunityService;
        const sessions = yield* SessionService;

        // Every group the action writes to, also one whose poll it only closes
        const chatsOf = Effect.fn('ActionTargetService.chatsOf')(function* (action: typeof ActionSchema.Type, context: Place) {
            switch (action._tag) {
                case 'create_session': {
                    return action.announce ? pollChat(action.chatId, context) : [];
                }
                case 'announce_session':
                case 'forward_poll': {
                    return pollChat(action.chatId, context);
                }
                case 'update_session': {
                    return [...noticeChats(action), ...(action.promotion?.targets.map(target => target.chatId) ?? [])];
                }
                case 'cancel_session': {
                    return [...noticeChats(action), ...(yield* pollPostService.closureOf(action.sessionId)).chatIds];
                }
                case 'publish_teams': {
                    return action.preview.chatIds ?? [];
                }
                case 'delete_session':
                case 'close_poll': {
                    return (yield* pollPostService.closureOf(action.sessionId)).chatIds;
                }
                case 'create_person':
                case 'rename_person':
                case 'merge_people':
                case 'grant_admin':
                case 'set_rating':
                case 'link_alias':
                case 'unlink_alias':
                case 'create_venue':
                case 'update_venue': {
                    return [];
                }
                default: {
                    return action satisfies never;
                }
            }
        });

        // The groups the action writes to, none for an action that stays private
        const groupsTouched = Effect.fn('ActionTargetService.groupsTouched')(function* (action: typeof ActionSchema.Type, context: Place) {
            const groups = yield* (action._tag === 'close_poll' ? communityService.linkedChatsOf : communityService.postingChatsOf)(
                context.communityId
            );
            const chats = yield* chatsOf(action, context);

            return groups.filter(({ chatId }) => chats.includes(String(chatId)));
        });

        // A previewed destination is checked against the current links and never swapped for another chat
        const linkedTarget = Effect.fn('ActionTargetService.linkedTarget')(function* (
            context: ActionContextInterface,
            destination: Destination,
            requester: bigint | undefined
        ) {
            const { chatId, topicId } = destination;

            if (!isDefined(chatId)) {
                return Option.isSome(context.group)
                    ? context.group.value
                    : yield* ActionFailedError.make({ failure: { code: 'no_group' } });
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

        // A request to the approver ends with the kick-off that is planned now
        const kickoffOf = Effect.fn('ActionTargetService.kickoffOf')(function* (
            action: typeof ActionSchema.Type,
            context: ActionContextInterface
        ) {
            if (action._tag === 'create_session') {
                return instantOf(action.localDate, action.localTime, context.timezone);
            }

            return 'sessionId' in action && isDefined(action.sessionId)
                ? (yield* sessions.require(context.communityId, action.sessionId)).startsAt
                : null;
        });

        const plannedKickoff = Effect.fn('ActionTargetService.plannedKickoff')(function* (
            action: typeof ActionSchema.Type,
            communityId: CommunityIdType
        ) {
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

        const requireKickoff = Effect.fn('ActionTargetService.requireKickoff')(function* (
            action: typeof ActionSchema.Type,
            context: ActionContextInterface
        ) {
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

        return { groupsTouched, linkedTarget, kickoffOf, requireKickoff };
    })
}) {
    static readonly layer = Layer.effect(ActionTargetService, ActionTargetService.make);
}

import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { describeAction } from '../actions/describe-action';
import { decideAction, proposeAction } from '../actions/pending-action.service';
import { groupLocaleOf, mainGroupOf } from '../community/community.repository';
import { withNotice } from '../notify/notice-preview';
import { publishTeamsAction } from '../teams/team.service';

import { linkGroup } from './link-group';

import type { ActionSchema } from '@rondo/contracts';

const groupFor = Effect.fn('Testing.groupFor')(function* (communityId: string, chatId?: bigint) {
    const linked = yield* mainGroupOf(communityId);

    if (Option.isNone(linked) && isDefined(chatId)) {
        yield* linkGroup(communityId, { chatId: Number(chatId) });

        return Option.some({ chatId, topicId: null });
    }

    return linked;
});

export const teamsActionAsOwner = Effect.fn('Testing.teamsActionAsOwner')(function* (
    communityId: string,
    sessionId: string,
    teams: (typeof ActionSchema.cases.publish_teams.Type)['teams'] | null,
    chatId?: bigint
) {
    return yield* publishTeamsAction({
        communityId,
        sessionId,
        teams,
        teamCount: 2,
        locale: 'uk',
        privateChatId: null,
        fallback: yield* groupFor(communityId, chatId),
        actorPersonId: null
    });
});

export const proposeAs = Effect.fn('Testing.proposeAs')(function* (
    communityId: string,
    tgUserId: bigint,
    action: typeof ActionSchema.Type
) {
    const group = yield* groupFor(communityId);
    const context = { communityId, group, groupLocale: yield* groupLocaleOf(communityId) };
    const shown = yield* withNotice(action, context);
    const summary = yield* describeAction(shown, 'uk', communityId);

    return yield* proposeAction({ communityId, tgUserId, action: shown, summary });
});

export const confirmAsOwner = Effect.fn('Testing.confirmAsOwner')(function* (
    communityId: string,
    action: typeof ActionSchema.Type,
    chatId?: bigint
) {
    const group = yield* groupFor(communityId, chatId);
    const actionId = yield* proposeAs(communityId, 42n, action);

    return yield* decideAction({
        actionId,
        tgUserId: 42n,
        confirm: true,
        context: id => Effect.succeed({ communityId: id, timezone: 'Europe/Vienna', group, groupLocale: 'uk', actorPersonId: null })
    });
});

const answerAs = (actionId: string, tgUserId: bigint, confirm: boolean, now?: Date) =>
    decideAction({
        actionId,
        tgUserId,
        confirm,
        ...(isDefined(now) ? { now } : {}),
        context: (communityId, requester) =>
            mainGroupOf(communityId).pipe(
                Effect.orDie,
                Effect.map(group => ({
                    communityId,
                    timezone: 'Europe/Vienna',
                    group,
                    groupLocale: 'uk' as const,
                    actorPersonId: null,
                    requester
                }))
            )
    });

export const decideAs = (actionId: string, tgUserId: bigint, now?: Date) => answerAs(actionId, tgUserId, true, now);

export const withdrawAs = (actionId: string, tgUserId: bigint, now?: Date) => answerAs(actionId, tgUserId, false, now);

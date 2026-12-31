import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { displayOfVenue } from '../actions/describe-action.ts';
import { PollPostService } from '../post/service/poll-post.service.ts';
import { NoticeService } from '../schedule/service/notice.service.ts';
import { SessionService } from '../session/service/session.service.ts';
import { changedCapacity } from '../session/util/changed-capacity.util.ts';
import { PollAudienceService } from '../signup/service/poll-audience.service.ts';

import type { GroupTargetInterface } from '../@generic/interface/group-target.interface.ts';
import type { ActionContext } from '../actions/action.model.ts';
import type { SessionViewInterface } from '../session/interface/session-view.interface.ts';
import type { ActionSchema } from '@rondo/contracts';

type NoticeContext = Pick<ActionContext, 'communityId' | 'group' | 'groupLocale' | 'requester'>;

type NoticeAction = Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>;

export const isNoticeAction = (action: typeof ActionSchema.Type): action is NoticeAction =>
    action._tag === 'update_session' || action._tag === 'cancel_session';

const afterChange = Effect.fn('Core.afterChange')(function* (
    game: SessionViewInterface,
    action: typeof ActionSchema.cases.update_session.Type
) {
    const display = isDefined(action.venueId) ? yield* displayOfVenue(action.venueId, game.communityId) : {};

    return {
        ...game,
        ...display,
        localDate: action.localDate ?? game.localDate,
        localTime: action.localTime ?? game.localTime,
        ...changedCapacity(game, action),
        venueId: action.venueId ?? game.venueId
    };
});

export const previewedTargets = (action: NoticeAction): readonly GroupTargetInterface[] =>
    action.preview?.targets.map(target => ({ chatId: BigInt(target.chatId), topicId: target.topicId })) ?? [];

const noticeTargetsOf = Effect.fn('Core.noticeTargetsOf')(function* (context: NoticeContext, sessionId: string) {
    const pollAudienceService = yield* PollAudienceService;

    const requester = isDefined(context.requester) ? [{ chatId: context.requester, topicId: null }] : [];

    return yield* pollAudienceService.noticeTargets(sessionId, Option.isSome(context.group) ? [context.group.value] : requester, requester);
});

const noticeHtml = Effect.fn('Core.noticeHtml')(function* (action: NoticeAction, game: SessionViewInterface, context: NoticeContext) {
    const noticeService = yield* NoticeService;

    const locale = context.groupLocale;

    switch (action._tag) {
        case 'update_session': {
            return yield* noticeService.sessionHtml({ before: game, after: yield* afterChange(game, action), locale });
        }
        case 'cancel_session': {
            return yield* noticeService.sessionHtml({ target: game, reason: action.reason, locale });
        }
        default: {
            return yield* Effect.die(new Error('not a notice'));
        }
    }
});

export const noticeOf = Effect.fn('Core.noticeOf')(function* (action: NoticeAction, context: NoticeContext) {
    const sessionService = yield* SessionService;

    const game = yield* sessionService.require(context.communityId, action.sessionId);
    const html = yield* noticeHtml(action, game, context);
    const targets = yield* noticeTargetsOf(context, action.sessionId);

    return { html, targets: targets.map(target => ({ chatId: String(target.chatId), topicId: target.topicId })) };
});

// A higher minimum raises the maximum: the action names it, and the limits it was confirmed against
const withLimits = Effect.fn('Core.withLimits')(function* (action: typeof ActionSchema.Type, communityId: string) {
    const sessionService = yield* SessionService;

    if (action._tag !== 'update_session' || (!isDefined(action.capacityMin) && Predicate.isUndefined(action.capacityMax))) {
        return action;
    }
    const game = yield* sessionService.require(communityId, action.sessionId);
    const { capacityMax } = changedCapacity(game, action);
    const asked = Predicate.isUndefined(action.capacityMax) ? game.capacityMax : action.capacityMax;

    return {
        ...action,
        ...(capacityMax === asked ? {} : { capacityMax }),
        seen: { capacityMin: game.capacityMin, capacityMax: game.capacityMax }
    };
});

export const withNotice = Effect.fn('Core.withNotice')(function* (requested: typeof ActionSchema.Type, context: NoticeContext) {
    const pollPostService = yield* PollPostService;

    const action = yield* withLimits(requested, context.communityId);
    const isClosing = action._tag === 'cancel_session' || action._tag === 'delete_session' || action._tag === 'close_poll';
    const closing = isClosing ? { ...action, closes: yield* pollPostService.closureOf(action.sessionId) } : action;

    return isNoticeAction(closing) && closing.notify ? { ...closing, preview: yield* noticeOf(closing, context) } : closing;
});

// What was shown for the groups: the text, its targets, and the poll copies that close
const shownOf = (action: typeof ActionSchema.Type): string => {
    const closes = 'closes' in action && isNotEmptyArray([...(action.closes?.chatIds ?? [])]) ? action.closes : null;

    return JSON.stringify([isNoticeAction(action) && action.notify ? action.preview : null, closes]);
};

export const isStillShown = (action: typeof ActionSchema.Type, context: NoticeContext) =>
    withNotice(action, context).pipe(Effect.map(fresh => shownOf(fresh) === shownOf(action)));

export const requirePreviewed = Effect.fn('Core.requirePreviewed')(function* (action: NoticeAction, context: NoticeContext) {
    return (yield* isStillShown(action, context)) ? action : yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
});

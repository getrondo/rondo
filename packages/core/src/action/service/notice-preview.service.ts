import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
import { NoticeService } from '../../schedule/service/notice.service.ts';
import { GameRulesService } from '../../session/service/game-rules.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { changedCapacity } from '../../session/util/changed-capacity.util.ts';
import { isClosed } from '../../session/util/is-closed.util.ts';
import { PollAudienceService } from '../../signup/service/poll-audience.service.ts';
import { SeatService } from '../../signup/service/seat.service.ts';
import { isNoticeAction } from '../type-guard/is-notice-action.type-guard.ts';
import { isMinimumNotice } from '../util/is-minimum-notice.util.ts';

import { ActionSummaryService } from './action-summary.service.ts';

import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';
import type { ActionContextInterface } from '../interface/action-context.interface.ts';
import type { SessionIdType, ActionSchema } from '@rondo/contracts';

type NoticeContext = Pick<ActionContextInterface, 'communityId' | 'group' | 'groupLocale' | 'requester' | 'timezone'>;

type NoticeAction = Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>;

// What was shown for the groups: the text, its targets, and the poll copies that close
const shownOf = (action: typeof ActionSchema.Type): string => {
    const closes = 'closes' in action && isNotEmptyArray([...(action.closes?.chatIds ?? [])]) ? action.closes : null;

    return JSON.stringify([
        isNoticeAction(action) && action.notify ? action.preview : null,
        closes,
        action._tag === 'update_session' && isDefined(action.fieldsPlanned) ? [action.capacityMin, action.capacityMax] : null,
        action._tag === 'update_session' && isDefined(action.promotion) ? [action.promotion, action.seen?.occupied] : null
    ]);
};

export class NoticePreviewService extends Context.Service<NoticePreviewService>()('@rondo/core/NoticePreviewService', {
    make: Effect.gen(function* () {
        const actionSummaryService = yield* ActionSummaryService;
        const pollAudienceService = yield* PollAudienceService;
        const rules = yield* GameRulesService;
        const seats = yield* SeatService;
        const noticeService = yield* NoticeService;
        const sessionService = yield* SessionService;
        const pollPostService = yield* PollPostService;

        const afterChange = Effect.fn('NoticePreviewService.afterChange')(function* (
            game: SessionViewInterface,
            action: typeof ActionSchema.cases.update_session.Type
        ) {
            const display =
                isDefined(action.venueId) || isDefined(action.newVenueName)
                    ? yield* actionSummaryService.displayOfVenue(action.venueId, game.communityId)
                    : {};

            return {
                ...game,
                ...display,
                ...(isDefined(action.newVenueName) ? { venueName: action.newVenueName } : {}),
                localDate: action.localDate ?? game.localDate,
                localTime: action.localTime ?? game.localTime,
                ...changedCapacity(game, action),
                venueId: action.venueId ?? game.venueId
            };
        });

        const noticeTargetsOf = Effect.fn('NoticePreviewService.noticeTargetsOf')(function* (
            context: NoticeContext,
            sessionId: SessionIdType
        ) {
            const requester = isDefined(context.requester) ? [{ chatId: context.requester, topicId: null }] : [];

            return yield* pollAudienceService.noticeTargets(
                sessionId,
                Option.isSome(context.group) ? [context.group.value] : requester,
                requester
            );
        });

        const noticeHtml = Effect.fn('NoticePreviewService.noticeHtml')(function* (
            action: NoticeAction,
            game: SessionViewInterface,
            context: NoticeContext
        ) {
            const locale = context.groupLocale;

            switch (action._tag) {
                case 'update_session': {
                    if (isMinimumNotice(action)) {
                        if (isClosed(game.status)) {
                            return yield* ActionFailedError.make({ failure: { code: 'game_over' } });
                        }
                        return yield* noticeService.sessionHtml({ target: game, locale, minimum: true });
                    }
                    return yield* noticeService.sessionHtml({ before: game, after: yield* afterChange(game, action), locale });
                }
                case 'cancel_session': {
                    return yield* noticeService.sessionHtml({ target: game, reason: action.reason, locale });
                }
                default: {
                    return action satisfies never;
                }
            }
        });

        const noticeOf = Effect.fn('NoticePreviewService.noticeOf')(function* (action: NoticeAction, context: NoticeContext) {
            const game = yield* sessionService.require(context.communityId, action.sessionId);
            const html = yield* noticeHtml(action, game, context);
            const targets = yield* noticeTargetsOf(context, action.sessionId);

            return { html, targets: targets.map(target => ({ chatId: String(target.chatId), topicId: target.topicId })) };
        });

        // A higher minimum raises the maximum: the action names it, and the limits it was confirmed against
        const withLimits = Effect.fn('NoticePreviewService.withLimits')(function* (
            action: typeof ActionSchema.Type,
            context: NoticeContext
        ) {
            if (
                action._tag !== 'update_session' ||
                (!isDefined(action.fieldsPlanned) && !isDefined(action.capacityMin) && !('capacityMax' in action))
            ) {
                return action;
            }
            const game = yield* sessionService.require(context.communityId, action.sessionId);
            const automatic = isDefined(action.fieldsPlanned) && action.customCapacity !== true;
            const { capacityMax, capacityMin } = automatic
                ? yield* rules.capacityForUpdate(game, action, context.timezone)
                : changedCapacity(game, action);
            const asked = 'capacityMax' in action ? action.capacityMax : game.capacityMax;

            const { waiting, occupied } = yield* seats.promotions(game.id, capacityMax);
            const losesMinimum =
                isDefined(action.fieldsPlanned) &&
                occupied >= changedCapacity(game, {}).capacityMin &&
                occupied + waiting.length < capacityMin;
            const players = waiting.map(({ personId, displayName }) => ({ personId, displayName }));
            const groups = isNotEmptyArray(players)
                ? yield* pollAudienceService.noticeTargets(game.id, Option.toArray(context.group), [])
                : [];
            const targets = groups.map(({ chatId, topicId }) => ({ chatId: String(chatId), topicId }));
            const titles = yield* pollPostService.chatTitles(
                targets.filter(target => target.chatId.startsWith('-')).map(target => target.chatId)
            );
            const { promotion: _previous, ...requested } = action;
            return {
                ...requested,
                ...(isNotEmptyArray(players) || losesMinimum ? { promotion: { players, targets, titles } } : {}),
                ...(automatic ? { capacityMin } : {}),
                ...(automatic || capacityMax !== asked ? { capacityMax } : {}),
                seen: {
                    customCapacity: game.customCapacity,
                    capacityMin: game.capacityMin,
                    capacityMax: game.capacityMax,
                    ...(isDefined(action.fieldsPlanned) || isNotEmptyArray(players) ? { occupied } : {})
                }
            };
        });

        const withNotice = Effect.fn('NoticePreviewService.withNotice')(function* (
            requested: typeof ActionSchema.Type,
            context: NoticeContext
        ) {
            const action = yield* withLimits(requested, context);
            const isClosing = action._tag === 'cancel_session' || action._tag === 'delete_session' || action._tag === 'close_poll';
            const closing = isClosing ? { ...action, closes: yield* pollPostService.closureOf(action.sessionId) } : action;

            return isNoticeAction(closing) && closing.notify ? { ...closing, preview: yield* noticeOf(closing, context) } : closing;
        });

        const isStillShown = Effect.fn('NoticePreviewService.isStillShown')(function* (
            action: typeof ActionSchema.Type,
            context: NoticeContext
        ) {
            const fresh = yield* withNotice(action, context);
            return shownOf(fresh) === shownOf(action);
        });

        return { noticeOf, withNotice, isStillShown };
    })
}) {
    static readonly layer = Layer.effect(NoticePreviewService, NoticePreviewService.make);
}

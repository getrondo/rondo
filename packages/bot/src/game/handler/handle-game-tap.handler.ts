import { isDefined } from '@rnw-community/shared';
import { SessionIdSchema, VenueIdSchema, type SessionIdType, ActionSchema } from '@rondo/contracts';
import { canChangeFields, VenueService, refusedAsNone, type SessionViewInterface, CommunityService, SessionService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { gameCallback } from '../../@generic/util/game-callback.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { GameActionService } from '../service/game-action.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { GameEditService } from '../service/game-edit.service.ts';
import { retryLabel } from '../util/retry-label.util.ts';

import { handleMinimumTap } from './handle-minimum-tap.handler.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { GameListViewType } from '../type/game-list-view.type.ts';

const listViews: Readonly<Record<string, GameListViewType>> = {
    t: 'time',
    dd: 'day',
    v: 'place',
    vl: 'venues',
    vn: 'venue_name',
    z: 'size',
    x: 'cancel'
};

const listTap = Effect.fn('Bot.gameListTap')(function* (
    user: MenuUserInterface,
    game: SessionViewInterface,
    tap: { readonly op: string; readonly arg: string; readonly messageId: number }
) {
    const { showGameList } = yield* GameEditService;

    const view = listViews[tap.op];

    if (!isDefined(view)) {
        return false;
    }

    yield* showGameList({
        user,
        game,
        list: {
            view,
            page: Number(tap.arg) || 0,
            notice: null,
            at: { messageId: tap.messageId, expected: null }
        }
    });

    return true;
});

const confirmRetry = Effect.fn('Bot.confirmRetry')(function* ({
    user,
    game,
    tap,
    messageId
}: {
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly tap: NonNullable<ReturnType<typeof gameCallback.parse>>;
    readonly messageId: number;
}) {
    const { liveDraftElsewhere } = yield* GameDraftService;
    const { showConfirm } = yield* GameEditService;
    const { showScreen } = yield* PrivateChatService;

    const communityService = yield* CommunityService;

    const { op, id, args } = tap;
    const [arg = '', topic = ''] = args;
    const chosen: typeof ActionSchema.Type =
        op === 'pam'
            ? { _tag: 'announce_session', sessionId: game.id, chatId: String(user.tgUserId) }
            : {
                  _tag: 'announce_session',
                  sessionId: game.id,
                  ...(/^-\d+$/u.test(arg) ? { chatId: arg, topicId: /^\d+$/u.test(topic) ? Number(topic) : null } : {})
              };
    const live = args.at(-1) === 'f' ? Option.none() : yield* liveDraftElsewhere(user, messageId);

    if (Option.isNone(live)) {
        return yield* showConfirm({ user, proposed: chosen, at: { messageId, expected: null } });
    }

    const chats = yield* communityService.postingChatsOf(user.communityId);
    const title = op === 'pam' ? null : (chats.find(chat => String(chat.chatId) === arg)?.title ?? '');
    return yield* showScreen(user.chatId, messageId, {
        text: menuText(user.locale, 'ngLive'),
        keyboard: [
            [{ text: menuText(user.locale, 'ngContinue'), callback_data: menuCallback.build('ngc') }],
            [{ text: retryLabel(user, title), callback_data: gameCallback.build(op, id, ...args, 'f') }]
        ]
    });
});

const compact = (value: string): string => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

const decodeAction = Schema.decodeUnknownOption(ActionSchema);

const changeOf = (
    user: MenuUserInterface,
    sessionId: SessionIdType,
    tap: { readonly op: string; readonly arg: string }
): typeof ActionSchema.Type | null => {
    const self = String(user.tgUserId);
    const venueId = tap.op === 'vs' ? fromShortId(tap.arg, VenueIdSchema) : null;
    const changes: Readonly<Record<string, () => typeof ActionSchema.Type | null>> = {
        p: () => ({ _tag: 'announce_session', sessionId }),
        pm: () => ({ _tag: 'announce_session', sessionId, chatId: self }),
        d: () => ({ _tag: 'delete_session', sessionId }),
        f: () => (/^-\d+$/u.test(tap.arg) ? { _tag: 'forward_poll', sessionId, chatId: tap.arg } : null),
        ts: () => ({ _tag: 'update_session', sessionId, localTime: `${tap.arg.slice(0, 2)}:${tap.arg.slice(2, 4)}`, notify: true }),
        ds: () => ({ _tag: 'update_session', sessionId, localDate: compact(tap.arg), notify: true }),
        vs: () => (isDefined(venueId) ? { _tag: 'update_session', sessionId, venueId, notify: true } : null),
        zi: () => (/^[1-9]\d?$/u.test(tap.arg) ? { _tag: 'update_session', sessionId, capacityMin: Number(tap.arg), notify: true } : null),
        zs: () => ({ _tag: 'update_session', sessionId, capacityMax: tap.arg === '0' ? null : Number(tap.arg), notify: true }),
        xr: () => Option.getOrNull(decodeAction({ _tag: 'cancel_session', sessionId, reason: tap.arg, notify: true }))
    };

    return changes[tap.op]?.() ?? null;
};

const raisesMaximum = (action: typeof ActionSchema.cases.update_session.Type, game: SessionViewInterface, op: string): boolean =>
    op === 'zs' && isDefined(game.capacityMax) && (!isDefined(action.capacityMax) || action.capacityMax > game.capacityMax);

export const handleGameTap = Effect.fn('Bot.handleGameTap')(function* (
    user: MenuUserInterface,
    tap: NonNullable<ReturnType<typeof gameCallback.parse>>,
    messageId: number
) {
    const { confirmTap, runGameAction, changeCapacity, forwardForRetry } = yield* GameActionService;
    const venueService = yield* VenueService;
    const { showConfirm } = yield* GameEditService;

    const sessionService = yield* SessionService;

    const {
        op,
        id,
        args: [arg = '']
    } = tap;

    if (op === 'ok') {
        return yield* confirmTap({ user, revision: id, notify: arg === '1', messageId });
    }

    const sessionId = fromShortId(id, SessionIdSchema);
    const game = isDefined(sessionId) ? yield* sessionService.findInCommunity(user.communityId, sessionId) : Option.none();

    if (Option.isNone(game)) {
        return Option.some(menuText(user.locale, 'unknownGame'));
    }

    if (yield* listTap(user, game.value, { op, arg, messageId })) {
        return Option.none<string>();
    }

    if (op === 'zm' || (op === 'zi' && isDefined(tap.args[1]))) {
        return yield* handleMinimumTap(user, game.value, { args: tap.args, messageId, op });
    }

    if (op === 'pf') {
        const current = game.value;
        if (!canChangeFields(current, user.now) || !['1', '2'].includes(arg)) {
            return Option.some(menuText(user.locale, 'stale'));
        }
        const fieldsPlanned = Number(arg);
        if (fieldsPlanned === (current.fieldsPlanned ?? 1)) {
            return Option.none<string>();
        }
        return yield* changeCapacity(user, { _tag: 'update_session', sessionId: current.id, fieldsPlanned, notify: false }, messageId);
    }
    if (op === 'fr') {
        const forward = yield* forwardForRetry(game.value.id, arg);

        return Option.isSome(forward)
            ? yield* runGameAction(user, forward.value, { messageId, revision: '', expected: null })
            : Option.some(menuText(user.locale, 'stale'));
    }

    if (op === 'pa' || op === 'pam') {
        yield* confirmRetry({ user, game: game.value, tap, messageId });

        return Option.none<string>();
    }

    if (op === 'pr') {
        return yield* runGameAction(
            user,
            { _tag: 'forward_poll', sessionId: game.value.id, chatId: String(user.tgUserId) },
            { messageId, revision: '', expected: null }
        );
    }

    const action = changeOf(user, game.value.id, { op, arg });

    if (!isDefined(action)) {
        return Option.some(menuText(user.locale, 'stale'));
    }

    if (action._tag === 'update_session' && raisesMaximum(action, game.value, op)) {
        return yield* changeCapacity(user, action, messageId);
    }
    const venue =
        action._tag === 'update_session' && isDefined(action.venueId)
            ? yield* venueService.require(user.communityId, action.venueId).pipe(refusedAsNone)
            : Option.some(null);

    if (Option.isNone(venue)) {
        return Option.some(menuText(user.locale, 'placeGone'));
    }

    yield* showConfirm({ user, proposed: action, at: { messageId, expected: null } });

    return Option.none<string>();
});

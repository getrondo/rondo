import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import {
    isNoticeAction,
    NoticePreviewService,
    PollTemplateService,
    formatSessionLabel,
    minimumOf,
    type SessionViewInterface,
    PollPostService,
    SessionService
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';

import { actionContextFor } from '../../context/action-context';
import { buttonBudget } from '../../utils/button-budget.util';
import { fitLabel } from '../../utils/fit-label.util';
import { labelWidth } from '../../utils/label-width.util';
import { toShortId } from '../../utils/to-short-id.util';
import { menuText, type MenuKey } from '../menu-text';
import { pollHtml } from '../new-game/new-game.screen';

import { changeNotes } from './change-notes';
import { sessionOf } from './game-draft';
import { targetOfAction, type GameTarget } from './game-target';

import type { MenuButton, MenuUser, Screen } from '../screen.interface';
import type { ActionSchema } from '@rondo/contracts';

const full = buttonBudget(1);

const groupHtml = Effect.fn('Bot.groupHtml')(function* (user: MenuUser, game: SessionViewInterface, action: typeof ActionSchema.Type) {
    const noticePreviewService = yield* NoticePreviewService;

    const pollTemplateService = yield* PollTemplateService;

    if (action._tag === 'forward_poll') {
        return menuText(user.locale, 'forwardBelow');
    }

    if (action._tag === 'announce_session') {
        const poll = yield* pollTemplateService.format(user.communityId, game, null);

        return pollHtml(poll);
    }

    if (isNoticeAction(action)) {
        const context = yield* actionContextFor(user.communityId, user.tgUserId);
        const notice = action.preview ?? (yield* noticePreviewService.noticeOf(action, context));

        return `<blockquote>${notice.html}</blockquote>`;
    }

    return '';
});

const okLabel = (user: MenuUser, action: typeof ActionSchema.Type, target: GameTarget, loud: boolean): string => {
    const { where } = target;
    const pick = (toKey: MenuKey, meKey: MenuKey, quietKey: MenuKey) => {
        if (!loud) {
            return menuText(user.locale, quietKey);
        }

        if (target.me) {
            return menuText(user.locale, meKey);
        }

        const listed = toKey === 'notifyTo' || toKey === 'cancelTo' ? target.reached : null;
        const key = isDefined(listed) && (toKey === 'notifyTo' || toKey === 'cancelTo') ? (`${toKey}List` as const) : toKey;
        const named = isDefined(listed) ? listed.sees : where;
        const room = full - labelWidth(menuText(user.locale, key, { where: '' }));

        return menuText(user.locale, key, { where: fitLabel(named, room) });
    };

    if (action._tag === 'update_session') {
        return pick('notifyTo', 'notifyMe', 'notifyNo');
    }

    if (action._tag === 'cancel_session') {
        return pick('cancelTo', 'cancelMe', 'cancelNo');
    }

    if (action._tag === 'delete_session') {
        return menuText(user.locale, 'deleteYes');
    }

    return pick('sendTo', action._tag === 'publish_teams' ? 'sendMeShort' : 'sendMe', 'notifyNo');
};

const isOptional = (action: typeof ActionSchema.Type) => action._tag === 'update_session' || action._tag === 'cancel_session';

const seesText = (user: MenuUser, action: typeof ActionSchema.Type, target: GameTarget): string => {
    if (target.silent) {
        return menuText(user.locale, 'noAudience');
    }
    if (target.me) {
        return menuText(user.locale, 'meSees');
    }

    return isDefined(target.reached)
        ? menuText(user.locale, isOptional(action) ? 'noticeSeesIf' : 'noticeSees', { where: escapeHtml(target.reached.sees) })
        : menuText(user.locale, isOptional(action) ? 'groupSeesIf' : 'groupSees', { where: escapeHtml(target.where) });
};

const loudChoices = (action: typeof ActionSchema.Type, silent: boolean): readonly boolean[] => {
    if (!isOptional(action)) {
        return [true];
    }
    if (silent) {
        return [false];
    }

    // The list shows a new minimum by itself, so an announcement is the exception
    return action._tag === 'update_session' && isDefined(action.capacityMin) ? [false, true] : [true, false];
};

export const confirmScreen = Effect.fn('Bot.confirmScreen')(function* (
    user: MenuUser,
    action: typeof ActionSchema.Type,
    revision: number,
    notice: string | null
) {
    const sessionService = yield* SessionService;
    const pollPostService = yield* PollPostService;

    const sessionId = sessionOf(action);
    const game = yield* sessionService.require(user.communityId, sessionId);
    const target = yield* targetOfAction(user, action, sessionId);
    const ok = (loud: boolean): MenuButton => ({
        text: okLabel(user, action, target, loud),
        callback_data: `c:ok:${revision}:${loud ? 1 : 0}`
    });
    const nav = [{ text: menuText(user.locale, 'back'), callback_data: `m:g:${toShortId(sessionId)}` }];

    const outlook = yield* pollPostService.closureOutlook('closes' in action ? (action.closes ?? null) : null);
    const where = escapeHtml(outlook.where);
    const closedIn = isNotEmptyString(where) ? [menuText(user.locale, 'closesIn', { where })] : [];
    const closes = outlook.isBlocked
        ? [menuText(user.locale, 'pollStaysOpen', { where })]
        : [menuText(user.locale, 'pollCloses'), ...closedIn];

    if (action._tag === 'delete_session') {
        const label = escapeHtml(formatSessionLabel(user.locale, game));

        return {
            text: [
                menuText(user.locale, 'deleteAsk', { label }),
                ...(outlook.hasPoll ? closes : []),
                ...(outlook.hasPoll && !outlook.isBlocked ? [menuText(user.locale, 'copiesStay')] : [])
            ].join('\n'),
            keyboard: [[ok(false)], nav]
        } satisfies Screen;
    }

    const notes = action._tag === 'update_session' ? yield* changeNotes(user, game, action) : [];
    const isGroupPoll = (action._tag === 'announce_session' || action._tag === 'forward_poll') && !target.me;
    const closing = action._tag === 'cancel_session' && outlook.hasPoll ? closes : [];
    const count = String(minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned));
    const later = isGroupPoll
        ? [
              menuText(user.locale, 'closesAfter'),
              ...(action._tag === 'announce_session' ? [menuText(user.locale, 'listUnderPoll', { count })] : [])
          ]
        : [];

    return {
        text: [
            ...(isDefined(notice) ? [notice] : []),
            seesText(user, action, target),
            yield* groupHtml(user, game, action),
            ...notes,
            ...closing,
            ...later
        ].join('\n'),
        keyboard: [...loudChoices(action, target.silent).map(loud => [ok(loud)]), nav]
    } satisfies Screen;
});

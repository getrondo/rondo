import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import {
    toShortId,
    isMinimumNotice,
    type SessionViewInterface,
    type PollPostService,
    formatSessionLabel,
    minimumOf,
    promotionText
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { gameCallback } from '../../@generic/util/game-callback.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { GameTargetInterface } from '../interface/game-target.interface.ts';
import type { ActionSchema } from '@rondo/contracts';
import type * as Effect from 'effect/Effect';

const isOptional = (action: typeof ActionSchema.Type) =>
    (action._tag === 'update_session' && !isMinimumNotice(action)) || action._tag === 'cancel_session';

const seesText = (user: MenuUserInterface, action: typeof ActionSchema.Type, target: GameTargetInterface): string => {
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
    if (isMinimumNotice(action) && silent) {
        return [];
    }
    if (!isOptional(action)) {
        return [true];
    }
    if (silent) {
        return [false];
    }

    // The list shows a new minimum by itself, so an announcement is the exception
    return action._tag === 'update_session' && isDefined(action.capacityMin) ? [false, true] : [true, false];
};

const full = buttonBudget(1);

const okLabel = ({
    user,
    action,
    target,
    loud
}: {
    readonly user: MenuUserInterface;
    readonly action: typeof ActionSchema.Type;
    readonly target: GameTargetInterface;
    readonly loud: boolean;
}): string => {
    const { where } = target;
    const pick = (toKey: MenuKeyType, meKey: MenuKeyType, quietKey: MenuKeyType) => {
        if (!loud) {
            return menuText(user.locale, quietKey);
        }

        if (target.me) {
            return menuText(user.locale, meKey);
        }

        const listed = toKey === 'notifyTo' || toKey === 'cancelTo' || toKey === 'sendToList' ? target.reached : null;
        const key = isDefined(listed) && (toKey === 'notifyTo' || toKey === 'cancelTo') ? (`${toKey}List` as const) : toKey;
        const named = isDefined(listed) ? listed.told : where;
        const room = full - labelWidth(menuText(user.locale, key, { where: '' }));

        return menuText(user.locale, key, { where: fitLabel(named, room) });
    };

    if (isMinimumNotice(action)) {
        return pick('sendToList', 'sendMeShort', 'notifyNo');
    }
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

export const confirmationScreen = ({
    user,
    game,
    action,
    target,
    revision,
    notice,
    notes,
    outlook,
    html
}: {
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly action: typeof ActionSchema.Type;
    readonly target: GameTargetInterface;
    readonly revision: number;
    readonly notice: string | null;
    readonly notes: readonly string[];
    readonly outlook: Effect.Success<ReturnType<PollPostService['Service']['closureOutlook']>>;
    readonly html: string;
}) => {
    const sessionId = game.id;
    const ok = (loud: boolean): MenuButtonInterface => ({
        text: okLabel({ user, action, target, loud }),
        callback_data: gameCallback.build('ok', revision, loud ? 1 : 0)
    });
    const nav = [{ text: menuText(user.locale, 'back'), callback_data: menuCallback.build('g', toShortId(sessionId)) }];

    if (action._tag === 'update_session' && isDefined(action.promotion)) {
        const { question, button } = promotionText(user.locale, action);
        return {
            text: [...(isDefined(notice) ? [notice] : []), escapeHtml(question)].join('\n'),
            keyboard:
                labelWidth(button) > buttonBudget(2) ? [[{ ...ok(false), text: button }], nav] : [[{ ...ok(false), text: button }, ...nav]]
        } satisfies ScreenInterface;
    }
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
        } satisfies ScreenInterface;
    }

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
        text: [...(isDefined(notice) ? [notice] : []), seesText(user, action, target), html, ...notes, ...closing, ...later].join('\n'),
        keyboard: [...loudChoices(action, target.silent).map(loud => [ok(loud)]), nav]
    } satisfies ScreenInterface;
};

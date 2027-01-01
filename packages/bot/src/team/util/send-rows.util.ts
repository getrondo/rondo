import { isNotEmptyArray } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';
import { isClosed, countOf, type PlannedDeliveryInterface } from '@rondo/core';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { asNewMessage } from '../constant/as-new-message.constant.ts';

import { teamsText } from './teams-text.util.ts';
import { whereOf } from './where-of.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const sendLabel = (
    locale: LocaleEnum,
    deliveries: readonly [PlannedDeliveryInterface, ...PlannedDeliveryInterface[]],
    view: EditorViewInterface
): string => {
    const { isUpdate } = view.plan;
    const teamCount = view.row.state.teams.length;
    const count = countOf(locale, 'team', teamCount);
    const counted = (where: string) => teamsText(locale, isUpdate ? 'updateCount' : 'sendCount', { count, where });
    if (deliveries.length > 1) {
        return teamCount > 2 ? counted('') : teamsText(locale, isUpdate ? 'updateAll' : 'sendAll');
    }
    if (teamCount <= 2 && isUpdate && deliveries.every(delivery => delivery.chatId > 0n)) {
        return teamsText(locale, 'updateMe');
    }

    const [only] = deliveries;
    const label = (title: string) => {
        const where = whereOf(locale, [{ ...only, title }], isUpdate ? 'at' : 'to');
        if (teamCount > 2) {
            return counted(` ${where}`);
        }
        return teamsText(locale, isUpdate ? 'updateTo' : 'sendTo', {
            where: isUpdate && locale === LocaleEnum.DE ? where.charAt(0).toUpperCase() + where.slice(1) : where
        });
    };
    return label(fitLabel(only.title ?? '', buttonBudget(1) - labelWidth(label(''))));
};

export const sendRows = (user: MenuUserInterface, view: EditorViewInterface): MenuButtonInterface[][] => {
    const due = view.plan.deliveries.filter(delivery => delivery.isDue);
    const base = { sessionId: view.row.sessionId, version: view.row.version, page: 0 };
    const { fingerprint } = view.plan;

    if (isClosed(view.inputs.game.status) || !isNotEmptyArray(due)) {
        return [];
    }

    // After a refused edit the admin chooses: a new message, or the edit once more
    return isNotEmptyArray(view.after?.refused ?? [])
        ? [
              [{ text: teamsText(user.locale, 'sendAsNew'), callback_data: teamsCallback.build(base, 'X', [fingerprint, asNewMessage]) }],
              [{ text: teamsText(user.locale, 'editAgain'), callback_data: teamsCallback.build(base, 'X', [fingerprint]) }]
          ]
        : [
              [
                  {
                      text: sendLabel(user.locale, due, view),
                      callback_data: teamsCallback.build(base, 'X', [fingerprint])
                  }
              ]
          ];
};

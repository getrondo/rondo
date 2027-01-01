import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';
import { toShortId, type PlannedDeliveryInterface } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { asNewMessage } from '../constant/as-new-message.constant.ts';
import { statusLines } from '../util/status-lines.util.ts';
import { teamsText } from '../util/teams-text.util.ts';
import { whereOf } from '../util/where-of.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PlannedDeliveryType } from '../type/planned-delivery.type.ts';

const sendLabel = (locale: LocaleEnum, deliveries: readonly PlannedDeliveryType[], isUpdate: boolean): string => {
    if (isUpdate && deliveries.every(delivery => delivery.chatId > 0n)) {
        return teamsText(locale, 'updateMe');
    }

    if (deliveries.length > 1) {
        return teamsText(locale, isUpdate ? 'updateAll' : 'sendAll');
    }

    const where = whereOf(locale, deliveries, isUpdate ? 'at' : 'to');
    return teamsText(locale, isUpdate ? 'updateTo' : 'sendTo', {
        where: isUpdate && locale === LocaleEnum.DE ? where.charAt(0).toUpperCase() + where.slice(1) : where
    });
};

const sendRows = (
    user: MenuUserInterface,
    view: EditorViewInterface,
    due: readonly PlannedDeliveryInterface[]
): MenuButtonInterface[][] => {
    const base = { sessionId: view.row.sessionId, version: view.row.version, page: 0 };
    const { fingerprint } = view.plan;

    if (!isNotEmptyArray(due)) {
        return [];
    }

    // After a refused edit the admin chooses: a new message, or the edit once more
    return isNotEmptyArray(view.after?.refused ?? [])
        ? [
              [{ text: teamsText(user.locale, 'sendAsNew'), callback_data: teamsCallback.build(base, 'X', [fingerprint, asNewMessage]) }],
              [{ text: teamsText(user.locale, 'editAgain'), callback_data: teamsCallback.build(base, 'X', [fingerprint]) }]
          ]
        : [[{ text: sendLabel(user.locale, due, view.plan.isUpdate), callback_data: teamsCallback.build(base, 'X', [fingerprint]) }]];
};

export const overviewScreen = (user: MenuUserInterface, view: EditorViewInterface, retries: MenuButtonInterface[][]) => {
    const { plan, row } = view;
    const due = plan.deliveries.filter(delivery => delivery.isDue);
    const base = { sessionId: row.sessionId, version: row.version, page: 0 };
    const variant = row.state.variant >= 0 ? { number: row.state.variant + 1, count: row.state.variants.length } : null;
    const hasVariants = row.state.variants.length > 1;

    return {
        text: [
            due[0]?.html ?? plan.deliveries[0]?.html ?? '',
            '',
            ...view.notes,
            ...(isNotEmptyArray(plan.diff) && plan.isUpdate ? [teamsText(user.locale, 'changes'), escapeHtml(plan.diff.join('\n'))] : []),
            ...(plan.clearsResult ? [teamsText(user.locale, 'clearsResult')] : []),
            ...(due.length > 1 ? [teamsText(user.locale, 'sendsTo', { where: escapeHtml(whereOf(user.locale, due, 'at')) })] : []),
            ...(view.offerLevels ? [teamsText(user.locale, 'nudge')] : []),
            ...statusLines(user, view)
        ].join('\n'),
        keyboard: [
            ...sendRows(user, view, due),
            ...retries,
            [{ text: teamsText(user.locale, 'editSquads'), callback_data: teamsCallback.build(base, 'e') }],
            [
                ...(hasVariants
                    ? [
                          {
                              text: isDefined(variant)
                                  ? teamsText(user.locale, 'nextVariant', variant)
                                  : teamsText(user.locale, 'nextVariantPlain'),
                              callback_data: teamsCallback.build(base, 'V')
                          }
                      ]
                    : []),
                { text: teamsText(user.locale, 'someone'), callback_data: teamsCallback.build(base, 'j') }
            ],
            ...(view.offerLevels
                ? [
                      [
                          { text: teamsText(user.locale, 'nudgeYes'), callback_data: teamsCallback.build(base, 'L') },
                          { text: teamsText(user.locale, 'nudgeLater'), callback_data: teamsCallback.build(base, 'O') }
                      ]
                  ]
                : []),
            [{ text: teamsText(user.locale, 'toGame'), callback_data: menuCallback.build('g', toShortId(row.sessionId)) }]
        ]
    } satisfies ScreenInterface;
};

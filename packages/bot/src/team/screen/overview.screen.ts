import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { toShortId } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { sendRows } from '../util/send-rows.util.ts';
import { statusLines } from '../util/status-lines.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const overviewScreen = (user: MenuUserInterface, view: EditorViewInterface, retries: MenuButtonInterface[][]) => {
    const { plan, row } = view;
    const send = sendRows(user, view);
    const due = plan.deliveries.find(delivery => delivery.isDue);
    const base = { sessionId: row.sessionId, version: row.version, page: 0 };
    const variant = row.state.variant >= 0 ? { number: row.state.variant + 1, count: row.state.variants.length } : null;
    const hasVariants = row.state.variants.length > 1;

    return {
        text: [
            due?.html ?? plan.deliveries[0]?.html ?? '',
            '',
            ...view.notes,
            ...(isNotEmptyArray(plan.diff) && plan.isUpdate ? [teamsText(user.locale, 'changes'), escapeHtml(plan.diff.join('\n'))] : []),
            ...(view.offerLevels ? [teamsText(user.locale, 'nudge')] : []),
            ...statusLines(user, view)
        ].join('\n'),
        keyboard: [
            ...send,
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

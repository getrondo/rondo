import { isDefined } from '@rnw-community/shared';
import { playersOf } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { badgeRows } from '../util/badge-rows.util.ts';
import { baseOf } from '../util/base-of.util.ts';
import { playerName } from '../util/player-name.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const playerColourScreen = (user: MenuUserInterface, view: EditorViewInterface, personId: string): ScreenInterface => {
    const position = playersOf(view.row.state).indexOf(personId);
    const fixed = view.inputs.affinities.get(personId)?.fixed;

    return {
        text: [teamHeader(user, view), teamsText(user.locale, 'playerColourTitle', { name: escapeHtml(playerName(view, personId)) })].join(
            '\n'
        ),
        keyboard: [
            ...badgeRows(user, fixed, index => teamsCallback.build(baseOf(view), 'Z', [position, index])),
            [
                {
                    text: `${teamsText(user.locale, 'autoColour')}${isDefined(fixed) ? '' : ' ✓'}`,
                    callback_data: teamsCallback.build(baseOf(view), 'Z', [position, 'auto'])
                }
            ],
            [{ text: teamsText(user.locale, 'toSettings'), callback_data: teamsCallback.build(baseOf(view), 's', [position]) }]
        ]
    };
};

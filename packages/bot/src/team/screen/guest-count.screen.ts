import { playersOf } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { baseOf } from '../util/base-of.util.ts';
import { editorBackRow } from '../util/editor-back-row.util.ts';
import { playerName } from '../util/player-name.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const guestCountScreen = (user: MenuUserInterface, view: EditorViewInterface, host: string): ScreenInterface => {
    const hostId = playersOf(view.row.state)[Number(host)];

    return {
        text: [teamHeader(user, view), teamsText(user.locale, 'guestCount', { name: escapeHtml(playerName(view, hostId ?? '')) })].join(
            '\n'
        ),
        keyboard: [
            [1, 2, 3].map(count => ({ text: `+${count}`, callback_data: teamsCallback.build(baseOf(view), 'P', [host, count]) })),
            editorBackRow(user, view)
        ]
    };
};

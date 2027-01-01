import { isDefined } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { editorBackRow } from '../util/editor-back-row.util.ts';
import { playerName } from '../util/player-name.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const namePrompt = (
    user: MenuUserInterface,
    view: EditorViewInterface,
    host?: EditorViewInterface['selected']
): ScreenInterface => ({
    text: [
        teamHeader(user, view),
        isDefined(host)
            ? teamsText(user.locale, 'guestPrompt', { name: escapeHtml(playerName(view, host)) })
            : teamsText(user.locale, 'namePrompt')
    ].join('\n'),
    keyboard: [editorBackRow(user, view)]
});

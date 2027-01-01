import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { badgeAt } from '../util/badge-at.util.ts';
import { badgeRows } from '../util/badge-rows.util.ts';
import { baseOf } from '../util/base-of.util.ts';
import { editorBackRow } from '../util/editor-back-row.util.ts';
import { teamAt } from '../util/team-at.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const colourScreen = (user: MenuUserInterface, view: EditorViewInterface, team: number): ScreenInterface => ({
    text: [
        teamHeader(user, view),
        teamsText(user.locale, 'colourTitle', { team: `${badgeAt(view, team)} ${teamAt(user.locale, view, team)}` })
    ].join('\n'),
    keyboard: [
        ...badgeRows(user, view.row.state.colours[team], index => teamsCallback.build(baseOf(view), 'C', [team, index])),
        editorBackRow(user, view)
    ]
});

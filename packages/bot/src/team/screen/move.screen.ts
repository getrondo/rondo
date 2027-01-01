import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { editorBackRow } from '../util/editor-back-row.util.ts';
import { playerPrompt } from '../util/player-prompt.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const moveScreen = (
    user: MenuUserInterface,
    view: EditorViewInterface,
    move: { readonly personId: PersonIdType; readonly team: number; readonly guests: number }
): ScreenInterface => {
    const { index, base, name, label } = playerPrompt(view, move.personId);

    return {
        text: [teamHeader(user, view), teamsText(user.locale, 'moveAsk', { name, count: move.guests })].join('\n'),
        keyboard: [
            [
                { text: teamsText(user.locale, 'moveAll'), callback_data: teamsCallback.build(base, 'm', [index, move.team, 1]) },
                {
                    text: teamsText(user.locale, 'moveOne', { name: label }),
                    callback_data: teamsCallback.build(base, 'm', [index, move.team, 0])
                }
            ],
            editorBackRow(user, view)
        ]
    };
};

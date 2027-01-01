import { isDefined } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { editorBackRow } from '../util/editor-back-row.util.ts';
import { playerPrompt } from '../util/player-prompt.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const removeScreen = (
    user: MenuUserInterface,
    view: EditorViewInterface,
    ask: {
        readonly personId: PersonIdType;
        readonly guests: number;
        readonly waiting: string | null;
        readonly hasStarted: boolean;
        // A played game only marks or unmarks a no-show
        readonly noShow: boolean | null;
    }
): ScreenInterface => {
    const { index, base, name, label } = playerPrompt(view, ask.personId);
    const remove = (key: 'withGuests' | 'onlyHost' | 'removeYes' | 'withdrew', guests: number): MenuButtonInterface => ({
        text: teamsText(user.locale, key, { count: ask.guests, name: label }),
        callback_data: teamsCallback.build(base, 'R', [index, guests])
    });
    const options =
        ask.guests > 0 ? [remove('withGuests', 1), remove('onlyHost', 0)] : [remove(ask.hasStarted ? 'withdrew' : 'removeYes', 0)];

    return {
        text: [
            teamHeader(user, view),
            teamsText(user.locale, 'removeAsk', { name }),
            ...(isDefined(ask.waiting) ? [teamsText(user.locale, 'waiting', { name: escapeHtml(ask.waiting) })] : [])
        ].join('\n'),
        keyboard: [
            ...(ask.hasStarted
                ? [
                      [
                          {
                              text: teamsText(user.locale, ask.noShow === true ? 'comeAfterAll' : 'noShow'),
                              callback_data: teamsCallback.build(base, 'o', [index])
                          }
                      ]
                  ]
                : []),
            ...(isDefined(ask.noShow) ? [] : options.map(option => [option])),
            editorBackRow(user, view)
        ]
    };
};

import { escapeHtml } from '@rondo/telegram';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { baseOf } from '../util/base-of.util.ts';
import { editorBackRow } from '../util/editor-back-row.util.ts';
import { queueLine } from '../util/queue-line.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const fullAsk = (
    user: MenuUserInterface,
    view: EditorViewInterface,
    ask: {
        readonly who: string;
        readonly taken: number;
        readonly limit: number;
        readonly op: string;
        readonly args: readonly (string | number)[];
    }
): ScreenInterface => ({
    text: [
        teamHeader(user, view),
        teamsText(user.locale, 'fullAsk', {
            taken: ask.taken,
            limit: ask.limit,
            name: escapeHtml(ask.op === 'P' ? teamsText(user.locale, 'guestsOf', { count: Number(ask.args[1]), name: ask.who }) : ask.who)
        }),
        ...queueLine(user.locale, view.waiting)
    ].join('\n'),
    keyboard: [
        [{ text: teamsText(user.locale, 'toQueue'), callback_data: teamsCallback.build(baseOf(view), ask.op, [...ask.args, 0]) }],
        [{ text: teamsText(user.locale, 'overLimit'), callback_data: teamsCallback.build(baseOf(view), ask.op, [...ask.args, 1]) }],
        editorBackRow(user, view)
    ]
});

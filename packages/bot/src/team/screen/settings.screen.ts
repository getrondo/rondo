import { isDefined } from '@rnw-community/shared';
import { type TierType, countOf, playersOf, usualTeamCount } from '@rondo/core';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { badgeAt } from '../util/badge-at.util.ts';
import { baseOf } from '../util/base-of.util.ts';
import { buttonNames } from '../util/button-names.util.ts';
import { editorBackRow } from '../util/editor-back-row.util.ts';
import { fitRows } from '../util/fit-rows.util.ts';
import { teamAt } from '../util/team-at.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const chunk = (buttons: readonly MenuButtonInterface[], size: number): MenuButtonInterface[][] =>
    Array.from({ length: Math.ceil(buttons.length / size) }, (_row, index) => buttons.slice(index * size, index * size + size));

const tierMark: Readonly<Record<TierType, string>> = { strong: '💪', normal: '🙂', new: '🌱' };

export const settingsScreen = (user: MenuUserInterface, view: EditorViewInterface): ScreenInterface => {
    const players = playersOf(view.row.state);
    const members = view.inputs.members.filter(member => !member.isGuest && players.includes(member.personId));
    const labels = buttonNames(members.map(member => member.displayName));
    const count = view.row.state.teams.length;
    const counts = [2, 3, 4, 5, 6].filter(
        entry => entry !== count && entry <= Math.max(2, usualTeamCount(players.length, view.inputs.game.fieldsPlanned) + 1)
    );

    const countLabel = (entry: number, index: number) => {
        if (index > 0) {
            return String(entry);
        }
        return counts.length <= 3 ? countOf(user.locale, 'team', entry) : `🔢 ${entry}`;
    };

    return {
        text: [teamHeader(user, view), teamsText(user.locale, 'settingsTitle')].join('\n'),
        keyboard: fitRows([
            ...chunk(
                counts.map((entry, index) => ({
                    text: countLabel(entry, index),
                    callback_data: teamsCallback.build(baseOf(view), 'n', [entry])
                })),
                4
            ),
            ...chunk(
                members.map(member => ({
                    text: labels(member.displayName, isDefined(member.tier) ? `${tierMark[member.tier]} ` : ''),
                    callback_data: teamsCallback.build(baseOf(view), 'Y', [players.indexOf(member.personId)])
                })),
                2
            ),
            ...chunk(
                view.row.state.teams.map((_members, team) => ({
                    text: teamsText(user.locale, 'colourOf', { team: `${badgeAt(view, team)} ${teamAt(user.locale, view, team)}` }),
                    callback_data: teamsCallback.build(baseOf(view), 'c', [team])
                })),
                2
            ),
            editorBackRow(user, view)
        ])
    };
};

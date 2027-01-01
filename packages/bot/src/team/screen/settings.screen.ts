import { isDefined } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';
import { type TierType, playersOf, usualTeamCount } from '@rondo/core';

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

const teamsCount = (locale: LocaleEnum, count: number): string => {
    const few = count >= 2 && count <= 4;

    return locale === LocaleEnum.RU ? `${count} ${few ? 'команды' : 'команд'}` : `${count} ${few ? 'команди' : 'команд'}`;
};

export const settingsScreen = (user: MenuUserInterface, view: EditorViewInterface): ScreenInterface => {
    const players = playersOf(view.row.state);
    const members = view.inputs.members.filter(member => !member.isGuest && players.includes(member.personId));
    const labels = buttonNames(members.map(member => member.displayName));
    const count = view.row.state.teams.length;
    const counts = [2, 3, 4, 5, 6].filter(
        entry => entry !== count && entry <= Math.max(2, usualTeamCount(players.length, view.inputs.game.fieldsPlanned) + 1)
    );

    return {
        text: [teamHeader(user, view), teamsText(user.locale, 'settingsTitle')].join('\n'),
        keyboard: fitRows([
            ...chunk(
                members.map(member => ({
                    text: `${isDefined(member.tier) ? `${tierMark[member.tier]} ` : ''}${labels.get(member.displayName) ?? member.displayName}`,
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
            ...chunk(
                counts.map(entry => ({
                    text: teamsText(user.locale, 'teamCount', { count: teamsCount(user.locale, entry) }),
                    callback_data: teamsCallback.build(baseOf(view), 'n', [entry])
                })),
                1
            ),
            editorBackRow(user, view)
        ])
    };
};

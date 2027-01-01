import { isDefined } from '@rnw-community/shared';
import { playersOf } from '@rondo/core';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';

import { badgeAt } from './badge-at.util.ts';
import { baseOf } from './base-of.util.ts';
import { teamAt } from './team-at.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const titleRow = (user: MenuUserInterface, view: EditorViewInterface, visible: readonly number[]): MenuButtonInterface[] => {
    const { teams } = view.row.state;
    const { selected } = view;
    const selectedTeam = isDefined(selected) ? teams.findIndex(members => members.includes(selected)) : -1;
    const selectedIndex = isDefined(view.selected) ? playersOf(view.row.state).indexOf(view.selected) : -1;

    const base = baseOf(view);
    return visible.map(team => {
        const prefix = isDefined(selected) && team !== selectedTeam ? '➡️ ' : `${badgeAt(view, team)} `;
        const suffix = ` · ${teams[team]?.length ?? 0}`;
        const fitted = fitLabel(teamAt(user.locale, view, team), buttonBudget(2) - labelWidth(prefix + suffix));
        const title = prefix + fitted.replace('…', '.') + suffix;

        if (!isDefined(view.selected)) {
            return { text: title, callback_data: teamsCallback.build(base, 'c', [team]) };
        }

        if (team === selectedTeam) {
            return { text: title, callback_data: teamsCallback.build(base, 'd') };
        }

        return {
            text: title,
            callback_data: teamsCallback.build(base, 'm', [selectedIndex, team])
        };
    });
};

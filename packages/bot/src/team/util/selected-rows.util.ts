import { isDefined } from '@rnw-community/shared';
import { SessionStatusEnum, type PersonIdType, type LocaleEnum } from '@rondo/contracts';
import { playersOf, badgeOfColour, teamName } from '@rondo/core';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';

import { baseOf } from './base-of.util.ts';
import { initialsOf } from './initials-of.util.ts';
import { playerName } from './player-name.util.ts';
import { teamsText } from './teams-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const fixedColourName = (locale: LocaleEnum, view: EditorViewInterface, personId: PersonIdType): string | null => {
    const badge = badgeOfColour(view.inputs.affinities.get(personId)?.fixed);

    return isDefined(badge) ? teamName(locale, badge.badge, 0) : null;
};

export const selectedRows = (user: MenuUserInterface, view: EditorViewInterface, uneven: boolean): MenuButtonInterface[][] => {
    const { selected } = view;
    if (!isDefined(selected)) {
        return [];
    }
    const base = baseOf(view);
    const index = playersOf(view.row.state).indexOf(selected);
    const button = (
        key: Parameters<typeof teamsText>[1],
        op: string,
        values: Readonly<Record<string, string>> = {}
    ): MenuButtonInterface => ({
        text: teamsText(user.locale, key, values),
        callback_data: teamsCallback.build(base, op, [index])
    });
    const isGuest = view.inputs.members.some(entry => entry.personId === selected && entry.isGuest);
    const colour = fixedColourName(user.locale, view, selected) ?? teamsText(user.locale, 'autoColour');

    const played = view.inputs.game.status === SessionStatusEnum.PLAYED;
    const started = user.now >= view.inputs.game.startsAt;
    const absence = button(view.noShows?.has(selected) === true ? 'comeAfterAll' : 'noShow', 'o');
    const deselect = { text: teamsText(user.locale, 'deselect'), callback_data: teamsCallback.build(base, 'd') };
    if (played) {
        return [[absence], [deselect]];
    }

    const number = view.roster.filter(entry => entry.hostId === selected).length + 1;
    // When the balance suggestion takes another row, keep the pager at the same height
    const attendance = uneven ? [[absence], [button('removeFull', 'r')]] : [[absence, button('removeMore', 'r')]];
    return [
        ...(started ? attendance : []),
        [
            button(view.row.state.keepers.includes(selected) ? 'keeperOff' : 'keeperOn', 'k'),
            button(view.row.state.locks.includes(selected) ? 'lockOff' : 'lockOn', 'l')
        ],
        ...(started ? [] : [[button('out', 'r')]]),
        ...(isGuest
            ? []
            : [
                  [
                      {
                          text: initialsOf(`${playerName(view, selected)} +${number}`, 1, '➕ '),
                          callback_data: teamsCallback.build(base, 'P', [index, 1])
                      },
                      button('namedGuest', 'g')
                  ],
                  [button('playerColour', 'z', { colour })]
              ]),
        [deselect]
    ];
};

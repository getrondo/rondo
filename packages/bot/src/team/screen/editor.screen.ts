import { isNotEmptyString, isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { playersOf, badgeOfColour, teamName, solverInputFor, formatSessionLabel, balanceOf, bestReturn } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { badgeAt } from '../util/badge-at.util.ts';
import { buttonNames } from '../util/button-names.util.ts';
import { fitRows } from '../util/fit-rows.util.ts';
import { initialsOf } from '../util/initials-of.util.ts';
import { playerName } from '../util/player-name.util.ts';
import { stackRows } from '../util/stack-rows.util.ts';
import { statusLines } from '../util/status-lines.util.ts';
import { teamAt } from '../util/team-at.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { TeamsBaseInterface } from '../../@generic/interface/teams-base.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PersonIdType, LocaleEnum } from '@rondo/contracts';

const pageSize = 2;

const playerButton = ({
    view,
    base,
    labels,
    personId
}: {
    readonly view: EditorViewInterface;
    readonly base: TeamsBaseInterface;
    readonly labels: ReadonlyMap<string, string>;
    readonly personId: PersonIdType;
}): MenuButtonInterface => {
    const index = playersOf(view.row.state).indexOf(personId);
    const marks = [view.row.state.locks.includes(personId) ? '🔒' : '', view.row.state.keepers.includes(personId) ? '🧤' : ''].join('');
    const name = labels.get(playerName(view, personId)) ?? playerName(view, personId);
    const isSelected = view.selected === personId;
    const text = `${isSelected ? '▶ ' : ''}${marks}${isNotEmptyString(marks) ? ' ' : ''}${name}`;

    if (isSelected) {
        return { text, callback_data: teamsCallback.build(base, 'd') };
    }

    return {
        text,
        callback_data: isDefined(view.selected)
            ? teamsCallback.build(base, 'w', [playersOf(view.row.state).indexOf(view.selected), index])
            : teamsCallback.build(base, 's', [index])
    };
};

const visibleTeams = (view: EditorViewInterface): number[] =>
    view.row.state.teams.map((_members, team) => team).slice(view.page * pageSize, view.page * pageSize + pageSize);

const playerRows = (view: EditorViewInterface, base: TeamsBaseInterface, labels: ReadonlyMap<string, string>): MenuButtonInterface[][] => {
    const shown = visibleTeams(view).map(team => view.row.state.teams[team] ?? []);
    const depth = Math.max(0, ...shown.map(members => members.length));

    return Array.from({ length: depth }, (_row, row) =>
        shown.map(members => {
            const personId = members[row];

            return isDefined(personId)
                ? playerButton({ view, base, labels, personId })
                : { text: '·', callback_data: teamsCallback.build(base, 'e') };
        })
    );
};

const fixedColourName = (locale: `${LocaleEnum}`, view: EditorViewInterface, personId: PersonIdType): string | null => {
    const badge = badgeOfColour(view.inputs.affinities.get(personId)?.fixed);

    return isDefined(badge) ? teamName(locale, badge.badge, 0) : null;
};

const selectedRows = (user: MenuUserInterface, view: EditorViewInterface, base: TeamsBaseInterface): MenuButtonInterface[][] => {
    const { selected } = view;
    if (!isDefined(selected)) {
        return [];
    }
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

    return [
        [
            button(view.row.state.keepers.includes(selected) ? 'keeperOff' : 'keeperOn', 'k'),
            button(view.row.state.locks.includes(selected) ? 'lockOff' : 'lockOn', 'l')
        ],
        [button('out', 'r'), ...(isGuest ? [] : [button('guestOf', 'G', { name: initialsOf(playerName(view, selected), 1) })])],
        ...(isGuest ? [] : [[button('playerColour', 'z', { colour })]]),
        [{ text: teamsText(user.locale, 'deselect'), callback_data: teamsCallback.build(base, 'd') }]
    ];
};

const pageRow = (user: MenuUserInterface, view: EditorViewInterface): MenuButtonInterface[][] => {
    const pages = Math.ceil(view.row.state.teams.length / pageSize);

    if (pages < 2) {
        return [];
    }

    const next = (view.page + 1) % pages;
    const others = view.row.state.teams.map((_members, team) => team).slice(next * pageSize, next * pageSize + pageSize);
    const badges = others.map(team => badgeAt(view, team)).join('');

    return [
        [
            {
                text: teamsText(user.locale, others.length > 1 ? 'otherTeams' : 'otherTeam', { badges }),
                // A selected player rides along to the other page and can be moved to a team there
                callback_data: isDefined(view.selected)
                    ? teamsCallback.build({ sessionId: view.row.sessionId, version: view.row.version, page: next }, 's', [
                          playersOf(view.row.state).indexOf(view.selected)
                      ])
                    : teamsCallback.build({ sessionId: view.row.sessionId, version: view.row.version, page: next }, 'e')
            }
        ]
    ];
};

const ofTeam: Readonly<Record<`${LocaleEnum}`, Readonly<Record<string, string>>>> = {
    uk: { '🔴': 'Червоних', '🔵': 'Синіх', '🟢': 'Зелених', '🟡': 'Жовтих', '⚪': 'Білих', '🟠': 'Помаранчевих' },
    ru: { '🔴': 'Красных', '🔵': 'Синих', '🟢': 'Зелёных', '🟡': 'Жёлтых', '⚪': 'Белых', '🟠': 'Оранжевых' }
};

// «Червоних 6», «в Червоних»: the plural form a count or a place takes, else the team's own name
const teamOf = (locale: `${LocaleEnum}`, badge: string, fallback: string): string => ofTeam[locale][badge] ?? fallback;

const teamOfAt = (locale: `${LocaleEnum}`, view: EditorViewInterface, team: number): string =>
    teamOf(locale, badgeAt(view, team), teamAt(locale, view, team));

const countsOf = (locale: `${LocaleEnum}`, view: EditorViewInterface, counts: readonly number[]): string =>
    counts.map((count, team) => `${teamOfAt(locale, view, team)} ${count}`).join(', ');

const keepersLine = (user: MenuUserInterface, view: EditorViewInterface): string[] => {
    const { teams, keepers } = view.row.state;
    const counts = teams.map(members => members.filter(personId => keepers.includes(personId)).length);
    const total = counts.reduce((sum, count) => sum + count, 0);
    const isSpread = counts.every(count => count >= Math.floor(total / teams.length) && count <= Math.ceil(total / teams.length));
    const only = counts.indexOf(total);

    if (isSpread) {
        return [];
    }

    if (only !== -1) {
        return [teamsText(user.locale, total === 2 ? 'keepersBoth' : 'keepersAll', { team: teamOfAt(user.locale, view, only) })];
    }

    return [teamsText(user.locale, 'keepersUneven', { counts: countsOf(user.locale, view, counts) })];
};

const balanceKey = (balance: number) => {
    if (balance >= 0.85) {
        return 'balanceEven' as const;
    }

    return balance >= 0.5 ? ('balanceClose' as const) : ('balanceUneven' as const);
};

const textOf = (user: MenuUserInterface, view: EditorViewInterface, isUneven: boolean): string => {
    const input = solverInputFor(view.inputs, view.row.state);
    const { selected } = view;
    const selectedTeam = isDefined(selected) ? view.row.state.teams.findIndex(members => members.includes(selected)) : -1;
    const prompt = isDefined(selected)
        ? teamsText(user.locale, 'picked', {
              name: escapeHtml(playerName(view, selected)),
              team: selectedTeam >= 0 ? teamAt(user.locale, view, selectedTeam) : teamsText(user.locale, 'notPlaced')
          })
        : teamsText(user.locale, 'pick');

    return [
        teamsText(user.locale, 'editorTitle', { label: escapeHtml(formatSessionLabel(user.locale, view.inputs.game)) }),
        ...view.notes,
        prompt,
        ...(isUneven
            ? [
                  teamsText(user.locale, 'uneven', {
                      counts: countsOf(
                          user.locale,
                          view,
                          view.row.state.teams.map(members => members.length)
                      )
                  })
              ]
            : []),
        ...keepersLine(user, view),
        ...(view.inputs.hasLevels ? [teamsText(user.locale, balanceKey(balanceOf(input, view.row.state.teams)))] : []),
        ...statusLines(user, view)
    ].join('\n');
};

const towards: Readonly<Record<`${LocaleEnum}`, Readonly<Record<string, string>>>> = {
    uk: { '🔴': 'до Червоних', '🔵': 'до Синіх', '🟢': 'до Зелених', '🟡': 'до Жовтих', '⚪': 'до Білих', '🟠': 'до Помаранчевих' },
    ru: { '🔴': 'к Красным', '🔵': 'к Синим', '🟢': 'к Зелёным', '🟡': 'к Жёлтым', '⚪': 'к Белым', '🟠': 'к Оранжевым' }
};

const towardsTeam = (locale: `${LocaleEnum}`, badge: string): string => `➡️ ${towards[locale][badge] ?? badge}`;

const titleRow = (user: MenuUserInterface, view: EditorViewInterface, base: TeamsBaseInterface): MenuButtonInterface[] => {
    const { teams } = view.row.state;
    const { selected } = view;
    const selectedTeam = isDefined(selected) ? teams.findIndex(members => members.includes(selected)) : -1;
    const selectedIndex = isDefined(view.selected) ? playersOf(view.row.state).indexOf(view.selected) : -1;

    return visibleTeams(view).map(team => {
        const title = `${badgeAt(view, team)} ${teamAt(user.locale, view, team)} · ${teams[team]?.length ?? 0}`;

        if (!isDefined(view.selected)) {
            return { text: title, callback_data: teamsCallback.build(base, 'c', [team]) };
        }

        if (team === selectedTeam) {
            return { text: title, callback_data: teamsCallback.build(base, 'd') };
        }

        return {
            text: towardsTeam(user.locale, badgeAt(view, team)),
            callback_data: teamsCallback.build(base, 'm', [selectedIndex, team])
        };
    });
};

export const editorScreen = (user: MenuUserInterface, view: EditorViewInterface): ScreenInterface => {
    const { state } = view.row;
    const base = { sessionId: view.row.sessionId, version: view.row.version, page: view.page };
    const back = bestReturn(solverInputFor(view.inputs, state), state.teams);
    const players = playersOf(state);
    const labels = buttonNames(players.map(personId => playerName(view, personId)));
    const button = (key: Parameters<typeof teamsText>[1], op: string, args: readonly (string | number)[] = []): MenuButtonInterface => ({
        text: teamsText(user.locale, key),
        callback_data: teamsCallback.build(base, op, args)
    });
    const pending = state.pending.map(personId => playerButton({ view, base, labels, personId }));
    const actions = isDefined(view.selected)
        ? [...selectedRows(user, view, base), ...pageRow(user, view)]
        : [
              ...(isNotEmptyArray(state.pending) ? [[button('place', 'b')]] : []),
              ...(isDefined(back)
                  ? [
                        [
                            {
                                text: teamsText(user.locale, 'even', {
                                    name: labels.get(playerName(view, back.personId)) ?? '',
                                    team: teamAt(user.locale, view, back.team)
                                }),
                                callback_data: teamsCallback.build(base, 'm', [players.indexOf(back.personId), back.team])
                            }
                        ]
                    ]
                  : []),
              ...pageRow(user, view),
              [
                  ...(isNotEmptyArray(state.history) ? [button('undoLast', 'u')] : []),
                  button(isNotEmptyArray(state.locks) ? 'shuffleRest' : 'shuffleAll', 'h')
              ],
              [button('someone', 'j'), button('settings', 'L')],
              [button('done', 'O')]
          ];

    return {
        text: textOf(user, view, isDefined(back)),
        keyboard: [
            ...fitRows([
                titleRow(user, view, base),
                ...playerRows(view, base, labels),
                ...(isNotEmptyArray(pending)
                    ? [
                          [
                              {
                                  text: teamsText(user.locale, 'pendingRow', { count: pending.length }),
                                  callback_data: teamsCallback.build(base, 'e')
                              }
                          ]
                      ]
                    : []),
                ...Array.from({ length: Math.ceil(pending.length / pageSize) }, (_row, row) =>
                    pending.slice(row * pageSize, row * pageSize + pageSize)
                )
            ]),
            ...stackRows(actions)
        ]
    };
};

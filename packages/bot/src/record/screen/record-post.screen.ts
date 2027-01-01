import { isDefined, isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { type GameViewInterface, winnerOf, formatSessionLabel, type ChatButtonType, chunks } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { changeText } from '../util/change-text.util.ts';
import { choiceButton } from '../util/choice-button.util.ts';
import { nameOf } from '../util/name-of.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { teamLabel } from '../util/team-label.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

const scorersShown = 30;

const cells = (values: readonly (string | number)[], tag: 'td' | 'th' = 'td'): string =>
    `<tr>${values.map(value => `<${tag}>${value}</${tag}>`).join('')}</tr>`;

const tableHtml = (locale: `${LocaleEnum}`, view: GameViewInterface): string =>
    `<table>${cells(['', recordText(locale, 'played'), recordText(locale, 'balance'), recordText(locale, 'points')], 'th')}${view.standings
        .map(row => cells([teamLabel(locale, view, row.team), row.played, `${row.scored}:${row.missed}`, `<b>${row.points}</b>`]))
        .join('')}</table>`;

const matchesHtml = (locale: `${LocaleEnum}`, view: GameViewInterface): string =>
    `<details><summary>${recordText(locale, 'matches', { count: view.record.matches.length })}</summary><table>${view.record.matches
        .map(({ teams, score }, index) =>
            cells([`${index + 1}`, teamLabel(locale, view, teams[0]), `<b>${score[0]}:${score[1]}</b>`, teamLabel(locale, view, teams[1])])
        )
        .join('')}</table></details>`;

const scorersLine = (view: GameViewInterface): string => {
    const scorers = [...view.record.totals.entries()]
        .filter(([, goals]) => goals > 0)
        .map(([personId, goals]) => ({ name: nameOf(view, personId), goals }))
        .toSorted((left, right) => right.goals - left.goals || left.name.localeCompare(right.name));

    return scorers
        .slice(0, scorersShown)
        .map(({ name, goals }) => `${escapeHtml(name)}${goals > 1 ? ` ${goals}` : ''}`)
        .join(', ');
};

const postHtml = (locale: `${LocaleEnum}`, view: GameViewInterface): string => {
    const winner = winnerOf(view);
    const hasTeams = view.teams.length > 1;
    const winnerLine = isDefined(winner) ? `🏆 <b>${teamLabel(locale, view, winner)}</b>` : recordText(locale, 'whoWon');
    const scorers = scorersLine(view);
    const lines = [
        `<b>⚽ ${escapeHtml(formatSessionLabel(locale, view.game))}</b>`,
        ...(hasTeams ? [winnerLine] : []),
        ...(isNotEmptyString(scorers) ? [`${recordText(locale, 'scorers')}: ${scorers}`] : [])
    ];
    const waiting = view.record.waiting.map(change => escapeHtml(changeText(locale, view, change)));

    return [
        `<p>${lines.join('<br>')}</p>`,
        ...(isNotEmptyArray(view.record.matches) ? [tableHtml(locale, view), matchesHtml(locale, view)] : []),
        ...(isNotEmptyArray(waiting) ? [`<p>${recordText(locale, 'waits')}<br>${waiting.slice(0, 5).join('<br>')}</p>`] : []),
        ...(isNotEmptyArray(view.record.matches) ? [] : [`<p><i>${recordText(locale, 'hint')}</i></p>`])
    ].join('');
};

const postKeyboard = (locale: `${LocaleEnum}`, view: GameViewInterface, boardLink: string | null): ChatButtonType[][] => {
    const { id } = view.game;
    const winner = winnerOf(view);
    const choices = view.teams.length > 1 && !isDefined(view.official) ? view.teams.map(({ ordinal }) => ordinal) : [];
    const options = choices.length === 2 ? [...choices, 0] : choices;
    const winnerButtons = options.map(ordinal =>
        choiceButton({ text: teamLabel(locale, view, ordinal), callback_data: recordCallback.build(id, 'w', ordinal) }, winner === ordinal)
    );
    const waiting = view.record.waiting.length;

    return [
        // Two in a row keep the longest colour name whole on a small phone
        ...chunks(winnerButtons, 2),
        [
            { text: recordText(locale, 'myGoals'), callback_data: recordCallback.build(id, 'g'), style: 'primary' },
            ...(view.teams.length > 1 ? [{ text: recordText(locale, 'match'), callback_data: recordCallback.build(id, 'a') }] : [])
        ],
        ...(waiting > 0 ? [[{ text: recordText(locale, 'agree', { count: waiting }), callback_data: recordCallback.build(id, 'o') }]] : []),
        ...(isDefined(boardLink) && view.teams.length > 1 ? [[{ text: recordText(locale, 'board'), url: boardLink }]] : [])
    ];
};

export const recordPost = (locale: `${LocaleEnum}`, view: GameViewInterface, boardLink: string | null) => ({
    html: postHtml(locale, view),
    keyboard: postKeyboard(locale, view, boardLink)
});

import { isDefined, isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { compareRows, tableDecides } from '@rondo/board';
import { type GameViewInterface, winnerOf, formatSessionLabel, type ChatButtonType, chunks, countOf } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { badgeOf } from '../util/badge-of.util.ts';
import { changeText } from '../util/change-text.util.ts';
import { choiceButton } from '../util/choice-button.util.ts';
import { fieldPrefix } from '../util/field-prefix.util.ts';
import { nameOf } from '../util/name-of.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { scoreLabel } from '../util/score-label.util.ts';
import { singleScore } from '../util/single-score.util.ts';
import { teamLabel } from '../util/team-label.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

const scorersShown = 3;

const cells = (values: readonly (string | number)[], tag: 'td' | 'th' = 'td'): string =>
    `<tr>${values.map(value => `<${tag}>${value}</${tag}>`).join('')}</tr>`;

const tableHtml = (locale: LocaleEnum, view: GameViewInterface): string => {
    const complete = view.standings[0]?.hasAllScores === true;
    const balance = complete ? [recordText(locale, 'balance')] : [];
    const rows = view.standings.map(row => {
        const goals = balance.map(() => (row.played > 0 ? `${row.scored}:${row.missed}` : '–'));
        return cells([teamLabel(locale, view, row.team), row.played, ...goals, `<b>${row.points}</b>`]);
    });
    return `<table>${cells(['', recordText(locale, 'played'), ...balance, recordText(locale, 'points')], 'th')}${rows.join('')}</table>`;
};

const matchesHtml = (locale: LocaleEnum, view: GameViewInterface): string =>
    `<details><summary>${recordText(locale, 'matches', { count: view.record.matches.length })}</summary><table>${view.record.matches
        .map((match, index) => {
            const pitch = fieldPrefix(locale, view, match.field);
            return cells([index + 1, `${pitch}${scoreLabel(locale, view, { ...match, bold: true })}`]);
        })
        .join('')}</table></details>`;

const scorersLine = (locale: LocaleEnum, view: GameViewInterface): string => {
    const scorers = [...view.record.totals.entries()]
        .filter(([, goals]) => goals > 0)
        .map(([personId, goals]) => ({ name: nameOf(view, personId), goals }))
        .toSorted((left, right) => right.goals - left.goals || left.name.localeCompare(right.name));

    const visible = scorers.slice(0, scorersShown).map(({ name, goals }) => `${escapeHtml(name)} ${goals}`);
    const count = scorers.length - visible.length;
    if (count > 0) {
        visible.push(recordText(locale, 'moreScorers', { count: countOf(locale, 'player', count) }));
    }

    return visible.join(', ');
};

const resultLines = (locale: LocaleEnum, view: GameViewInterface, finished: boolean): string[] => {
    const winner = winnerOf(view);
    if (view.teams.length < 2) {
        return [];
    }
    const match = view.teams.length === 2 ? singleScore(view.record) : null;
    if (isDefined(match)) {
        const left = teamLabel(locale, view, match.left);
        const right = teamLabel(locale, view, match.right);
        const mark = match.draw ? '🤝' : '🏆';
        const score = `${left} <b>${match.score}</b> ${right}`;

        return [finished ? `${mark} ${score}` : score];
    }
    if (!tableDecides(view.standings)) {
        if (!isDefined(winner)) {
            return [];
        }
        const label = teamLabel(locale, view, winner);
        return [finished && winner !== 0 ? `🏆 <b>${label}</b>` : label];
    }
    if (!finished) {
        return [];
    }
    const [first] = view.standings;
    if (!isDefined(first)) {
        return [];
    }
    const leaders = view.standings.filter(row => compareRows(first, row) === 0);
    const teams = leaders.map(row => badgeOf(view, row.team)).join(' ');
    return [leaders.length === 1 ? `🏆 <b>${teamLabel(locale, view, first.team)}</b>` : recordText(locale, 'tie', { teams })];
};

const reviewLabel = (locale: LocaleEnum, view: GameViewInterface): string => {
    const { waiting, matches } = view.record;
    const [change] = waiting;
    if (!isDefined(change) || waiting.length > 1) {
        return recordText(locale, 'agree', { count: waiting.length });
    }

    const { body } = change;
    if (body.kind === 'remove') {
        const number = matches.findIndex(match => match.id === body.targetId) + 1;
        if (number > 0) {
            return recordText(locale, 'reviewRemoval', { number });
        }
    }
    if (body.kind === 'winner' || body.kind === 'outcome') {
        return recordText(locale, 'reviewWinner');
    }
    if (body.kind === 'total' || body.kind === 'credit') {
        return recordText(locale, 'reviewGoals');
    }

    return recordText(locale, body.kind === 'score' ? 'reviewScore' : 'reviewOther');
};

const postKeyboard = (locale: LocaleEnum, view: GameViewInterface): ChatButtonType[][] => {
    const { id } = view.game;
    const winner = winnerOf(view);
    const showWinner = view.teams.length >= 2 && !tableDecides(view.standings);
    const score = isNotEmptyArray(view.record.matches) ? 'editScore' : 'score';
    const choices = showWinner && !isDefined(view.official) ? view.teams.map(({ ordinal }) => ordinal) : [];
    const options = choices.length === 2 ? [...choices, 0] : choices;
    const winnerButtons = options.map(ordinal =>
        choiceButton(
            { text: teamLabel(locale, view, ordinal), callback_data: recordCallback.build(id, 'w', ordinal) },
            winner === ordinal,
            2
        )
    );
    const rows = chunks(winnerButtons, 2);
    const goals = { text: recordText(locale, 'myGoals'), callback_data: recordCallback.build(id, 'g') };
    const match = { text: recordText(locale, view.teams.length === 2 ? score : 'match'), callback_data: recordCallback.build(id, 'a') };
    const actions = view.teams.length > 1 ? [goals, match] : [goals];
    const keyboard = view.teams.length >= 3 ? [[match, goals], ...rows] : [...rows, actions];
    if (isNotEmptyArray(view.record.waiting)) {
        keyboard.push([{ text: reviewLabel(locale, view), callback_data: recordCallback.build(id, 'o') }]);
    }

    return keyboard;
};

export const recordPost = (locale: LocaleEnum, view: GameViewInterface, finished: boolean) => (memory: string | null) => {
    const question =
        view.teams.length >= 2 && !tableDecides(view.standings) && !isDefined(winnerOf(view))
            ? [recordText(locale, view.teams.length > 2 ? 'best' : 'whoWon')]
            : [];
    const scorers = scorersLine(locale, view);
    const lines = [
        `<b>⚽ ${escapeHtml(formatSessionLabel(locale, view.game))}</b>`,
        ...resultLines(locale, view, finished),
        ...(isDefined(memory) ? [] : question),
        ...(isNotEmptyString(scorers) ? [`${recordText(locale, 'scorers')}: ${scorers}`] : [])
    ];
    const waiting = view.record.waiting.map(change => escapeHtml(changeText(locale, view, change)));

    const html = [
        `<p>${lines.join('<br>')}</p>`,
        ...(isDefined(memory) ? [`<blockquote>${escapeHtml(memory)}</blockquote>`] : []),
        ...((view.teams.length > 2 || view.record.matches.length > 1) && isNotEmptyArray(view.record.matches)
            ? [tableHtml(locale, view), matchesHtml(locale, view)]
            : []),
        ...(isNotEmptyArray(waiting) ? [`<p>${waiting.slice(0, 5).join('<br>')}</p>`] : []),
        ...(isDefined(memory) ? question.map(text => `<p>${text}</p>`) : []),
        ...(isDefined(memory) || isNotEmptyArray(view.entries) ? [] : [`<p><i>${recordText(locale, 'hint')}</i></p>`])
    ].join('');

    return { html, keyboard: postKeyboard(locale, view) };
};

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { formatSessionLabel } from '@rondo/core/i18n/messages';
import { winnerOf, type GameView } from '@rondo/core/record/game-record.service';
import { teamName } from '@rondo/core/teams/lineup-post';
import { chunks } from '@rondo/core/utils/chunks.util';
import { escapeHtml } from '@rondo/telegram/format/html';

import { recordData } from './record-callback';
import { recordText } from './record-text';

import type { MenuButton } from '../screen.interface';
import type { EntryBodySchema, LocaleEnum } from '@rondo/contracts';
import type { ChatButton } from '@rondo/core/interface/chat-button.interface';
import type { RecordedMatch, Waiting } from '@rondo/core/record/interface/game-record.interface';

const scorersShown = 30;

export const badgeOf = (view: GameView, ordinal: number): string => view.teams.find(team => team.ordinal === ordinal)?.badge ?? '';

export const teamLabel = (locale: `${LocaleEnum}`, view: GameView, ordinal: number): string => {
    const badge = badgeOf(view, ordinal);

    return ordinal === 0
        ? `🤝 ${recordText(locale, 'draw')}`
        : `${badge} ${teamName(
              locale,
              badge,
              view.teams.findIndex(team => team.ordinal === ordinal)
          )}`;
};

export const scoreLabel = (view: GameView, { teams, score }: Pick<RecordedMatch, 'teams' | 'score'>): string =>
    `${badgeOf(view, teams[0])} ${score[0]}:${score[1]} ${badgeOf(view, teams[1])}`;

export const nameOf = (view: GameView, personId: string): string => view.players.find(player => player.personId === personId)?.name ?? '…';

// What the record would say if this change counted
export const wantedText = (locale: `${LocaleEnum}`, view: GameView, body: typeof EntryBodySchema.Type): string => {
    switch (body.kind) {
        case 'winner': {
            return teamLabel(locale, view, body.team);
        }
        case 'total': {
            return `${body.goals} ⚽ ${nameOf(view, body.playerId)}`;
        }
        case 'score': {
            return scoreLabel(view, { teams: body.teams, score: body.goals });
        }
        case 'credit': {
            return `⚽ ${isDefined(body.scorerId) ? nameOf(view, body.scorerId) : '…'}`;
        }
        case 'remove': {
            const index = view.record.matches.findIndex(({ id }) => id === body.targetId);
            const match = view.record.matches[index];

            return `🗑 ${isDefined(match) ? `${index + 1}. ${scoreLabel(view, match)}` : recordText(locale, 'saysRemove')}`;
        }
        case 'leaves': {
            return `👋 ${teamLabel(locale, view, body.team)}`;
        }
        case 'reopen': {
            const match = view.record.matches.find(({ id }) => id === body.matchId);

            return `▶️ ${isDefined(match) ? scoreLabel(view, match) : '…'}`;
        }
        case 'decline':
        case 'goal': {
            return '⚽';
        }
        default: {
            return body satisfies never;
        }
    }
};

export const currentText = (locale: `${LocaleEnum}`, view: GameView, body: typeof EntryBodySchema.Type): string | null => {
    if (body.kind === 'winner') {
        const winner = winnerOf(view);

        return isDefined(winner) ? teamLabel(locale, view, winner) : null;
    }

    if (body.kind === 'total') {
        return wantedText(locale, view, { ...body, goals: view.record.totals.get(body.playerId) ?? 0 });
    }

    const match = body.kind === 'score' ? view.record.matches.find(({ id }) => id === body.matchId) : null;

    return isDefined(match) ? scoreLabel(view, match) : null;
};

export const whatChanges = (locale: `${LocaleEnum}`, view: GameView, body: typeof EntryBodySchema.Type): string => {
    if (body.kind === 'total') {
        return `${nameOf(view, body.playerId)} ⚽ ${view.record.totals.get(body.playerId) ?? 0} → ${body.goals}`;
    }

    const change = [currentText(locale, view, body), wantedText(locale, view, body)].filter(part => isDefined(part)).join(' → ');

    return body.kind === 'winner' ? `🏆 ${change}` : change;
};

export const changeText = (locale: `${LocaleEnum}`, view: GameView, { by, body }: Waiting): string =>
    `${nameOf(view, by)}: ${whatChanges(locale, view, body)}`;

const cells = (values: readonly (string | number)[], tag: 'td' | 'th' = 'td'): string =>
    `<tr>${values.map(value => `<${tag}>${value}</${tag}>`).join('')}</tr>`;

const tableHtml = (locale: `${LocaleEnum}`, view: GameView): string =>
    `<table>${cells(['', recordText(locale, 'played'), recordText(locale, 'balance'), recordText(locale, 'points')], 'th')}${view.standings
        .map(row => cells([teamLabel(locale, view, row.team), row.played, `${row.scored}:${row.missed}`, `<b>${row.points}</b>`]))
        .join('')}</table>`;

const matchesHtml = (locale: `${LocaleEnum}`, view: GameView): string =>
    `<details><summary>${recordText(locale, 'matches', { count: view.record.matches.length })}</summary><table>${view.record.matches
        .map(({ teams, score }, index) =>
            cells([`${index + 1}`, teamLabel(locale, view, teams[0]), `<b>${score[0]}:${score[1]}</b>`, teamLabel(locale, view, teams[1])])
        )
        .join('')}</table></details>`;

const scorersLine = (view: GameView): string => {
    const scorers = [...view.record.totals.entries()]
        .filter(([, goals]) => goals > 0)
        .map(([personId, goals]) => ({ name: nameOf(view, personId), goals }))
        .toSorted((left, right) => right.goals - left.goals || left.name.localeCompare(right.name));

    return scorers
        .slice(0, scorersShown)
        .map(({ name, goals }) => `${escapeHtml(name)}${goals > 1 ? ` ${goals}` : ''}`)
        .join(', ');
};

const postHtml = (locale: `${LocaleEnum}`, view: GameView): string => {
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

// Green would read as the green team, so a check mark shows the choice
export const choiceButton = (look: { readonly text: string; readonly callback_data: string }, isChosen: boolean): MenuButton =>
    isChosen ? { ...look, text: `✓ ${look.text}` } : look;

const postKeyboard = (locale: `${LocaleEnum}`, view: GameView, boardLink: string | null): ChatButton[][] => {
    const { id } = view.game;
    const winner = winnerOf(view);
    const choices = view.teams.length > 1 && !isDefined(view.official) ? view.teams.map(({ ordinal }) => ordinal) : [];
    const options = choices.length === 2 ? [...choices, 0] : choices;
    const winnerButtons = options.map(ordinal =>
        choiceButton({ text: teamLabel(locale, view, ordinal), callback_data: recordData(id, 'w', ordinal) }, winner === ordinal)
    );
    const waiting = view.record.waiting.length;

    return [
        // Two in a row keep the longest colour name whole on a small phone
        ...chunks(winnerButtons, 2),
        [
            { text: recordText(locale, 'myGoals'), callback_data: recordData(id, 'g'), style: 'primary' },
            ...(view.teams.length > 1 ? [{ text: recordText(locale, 'match'), callback_data: recordData(id, 'a') }] : [])
        ],
        ...(waiting > 0 ? [[{ text: recordText(locale, 'agree', { count: waiting }), callback_data: recordData(id, 'o') }]] : []),
        ...(isDefined(boardLink) && view.teams.length > 1 ? [[{ text: recordText(locale, 'board'), url: boardLink }]] : [])
    ];
};

export const recordPost = (locale: `${LocaleEnum}`, view: GameView, boardLink: string | null) => ({
    html: postHtml(locale, view),
    keyboard: postKeyboard(locale, view, boardLink)
});

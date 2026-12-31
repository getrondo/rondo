import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { chunks } from '@rondo/core/utils/chunks.util';
import { newestFirst } from '@rondo/core/utils/newest-first.util';
import { escapeHtml } from '@rondo/telegram/format/html';

import { buttonBudget } from '../../utils/button-budget.util';
import { fitLabel } from '../../utils/fit-label.util';
import { toShortId } from '../../utils/to-short-id.util';

import { recordData } from './record-callback';
import { badgeOf, changeText, choiceButton, currentText, nameOf, scoreLabel, teamLabel, wantedText, whatChanges } from './record-post';
import { recordText, type RecordKey } from './record-text';

import type { MenuButton, Screen } from '../screen.interface';
import type { LocaleEnum } from '@rondo/contracts';
import type { GameView } from '@rondo/core/record/game-record.service';
import type { Pair } from '@rondo/core/record/interface/entry-body.interface';
import type { Waiting } from '@rondo/core/record/interface/game-record.interface';

const namesPerPage = 12;
const matchesListed = 8;
// Telegram takes a hundred buttons, and two pitches fill a long evening
const matchesRemovable = 60;
const numbers = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
// More goals in one evening are rare
const mostAtFirst = 10;

export interface CardUser {
    readonly locale: `${LocaleEnum}`;
    readonly personId: string;
}

const button = (
    view: GameView,
    locale: `${LocaleEnum}`,
    key: RecordKey,
    ...data: readonly [string, ...(string | number)[]]
): MenuButton => ({
    text: recordText(locale, key),
    callback_data: recordData(view.game.id, ...data)
});

const numberRows = (dataOf: (value: number) => string): MenuButton[][] =>
    chunks(
        numbers.map(value => ({ text: String(value), callback_data: dataOf(value) })),
        5
    );

const withdrawRow = (view: GameView, locale: `${LocaleEnum}`, { entryId, body }: Waiting): MenuButton[] => [
    {
        text: fitLabel(recordText(locale, 'withdraw', { change: wantedText(locale, view, body) }), buttonBudget(1)),
        callback_data: recordData(view.game.id, 'z', toShortId(entryId))
    }
];

export const goalsCard = (view: GameView, { locale, personId }: CardUser, playerId: string, isMany?: boolean): Screen => {
    const isOwn = playerId === personId;
    const goals = view.record.totals.get(playerId) ?? null;
    const question = isOwn ? recordText(locale, 'howMany') : recordText(locale, 'howManyOf', { name: escapeHtml(nameOf(view, playerId)) });
    const asked = view.record.waiting.find(({ by, body }) => by === personId && body.kind === 'total' && body.playerId === playerId);
    const wanted = asked?.body.kind === 'total' ? asked.body.goals : null;
    const proposed = isDefined(wanted) ? [recordText(locale, 'proposed', { now: goals ?? 0, goals: wanted })] : [];
    const saved = isOwn && isDefined(goals) && !isDefined(asked) ? recordText(locale, 'goalsSaved', { goals }) : question;
    const player = isOwn ? [] : [toShortId(playerId)];
    const hasMany = isMany ?? (goals ?? 0) > mostAtFirst;
    const turn = {
        text: hasMany ? `‹ ${mostAtFirst}` : `${mostAtFirst + 1}+`,
        callback_data: recordData(view.game.id, 'm', hasMany ? 0 : 1, ...player)
    };
    const options = Array.from({ length: mostAtFirst + 1 }, (_option, index) => (hasMany ? index + mostAtFirst + 1 : index)).map(value =>
        choiceButton(
            { text: value === wanted ? `⏳ ${value}` : String(value), callback_data: recordData(view.game.id, 'n', value, ...player) },
            value === goals
        )
    );

    return {
        text: [saved, ...proposed].join('\n\n'),
        keyboard: [
            ...chunks(hasMany ? [turn, ...options] : [...options, turn], 6),
            ...(isDefined(asked) ? [withdrawRow(view, locale, asked)] : []),
            [button(view, locale, 'otherPlayer', 'p', 0), button(view, locale, 'ready', 'x')]
        ]
    };
};

export const playersCard = (view: GameView, { locale, personId }: CardUser, page: number): Screen => {
    const others = view.players.filter(player => player.personId !== personId);
    const shown = others.slice(page * namesPerPage, (page + 1) * namesPerPage);
    const turns = [
        ...(page > 0 ? [{ text: '◀️', callback_data: recordData(view.game.id, 'p', page - 1) }] : []),
        ...((page + 1) * namesPerPage < others.length ? [{ text: '▶️', callback_data: recordData(view.game.id, 'p', page + 1) }] : [])
    ];

    return {
        text: recordText(locale, 'whoScored'),
        keyboard: [
            ...chunks(
                shown.map(({ personId: playerId, name, team }) => {
                    const goals = view.record.totals.get(playerId) ?? 0;
                    const label = [isDefined(team) ? badgeOf(view, team) : '', name].filter(part => isNotEmptyString(part)).join(' ');

                    return {
                        text: fitLabel(goals > 0 ? `${label} · ${goals}` : label, buttonBudget(2)),
                        callback_data: recordData(view.game.id, 'q', toShortId(playerId))
                    };
                }),
                2
            ),
            ...(isNotEmptyArray(turns) ? [turns] : []),
            [button(view, locale, 'back', 'g'), button(view, locale, 'ready', 'x')]
        ]
    };
};

export const pairsCard = (
    view: GameView,
    { locale }: CardUser,
    { matchId, addedId = null, note = '' }: { readonly matchId: string; readonly addedId?: string | null; readonly note?: string }
): Screen => {
    const added = view.record.matches.find(({ id }) => id === addedId);
    const ordinals = view.teams.map(({ ordinal }) => ordinal);
    const known = view.record.matches
        .filter(({ id }) => id !== addedId)
        .slice(-matchesListed)
        .map(match => scoreLabel(view, match));
    const pairs = ordinals.flatMap((left, index) => ordinals.slice(index + 1).map((right): Pair => [left, right]));

    return {
        text: [
            ...(isNotEmptyString(note) ? [note] : []),
            // Two players often add the same match
            ...(isNotEmptyArray(known) ? [recordText(locale, 'already', { matches: known.join(' · ') })] : []),
            recordText(locale, 'whoPlayed')
        ].join('\n\n'),
        keyboard: [
            ...chunks(
                pairs.map(([left, right]) => ({
                    text: `${badgeOf(view, left)} – ${badgeOf(view, right)}`,
                    callback_data: recordData(view.game.id, 'b', `${left}-${right}`, toShortId(matchId))
                })),
                3
            ),
            // Under the pairs, so that a quick next match does not hit it
            ...(isDefined(added)
                ? [
                      [
                          {
                              text: recordText(locale, 'takeBack', { match: scoreLabel(view, added) }),
                              callback_data: recordData(view.game.id, 'e', toShortId(added.id))
                          }
                      ]
                  ]
                : []),
            [
                ...(view.record.matches.some(({ id }) => id !== addedId) ? [button(view, locale, 'removeMatch', 'd')] : []),
                button(view, locale, 'ready', 'x')
            ]
        ]
    };
};

export const scoreCard = (
    view: GameView,
    { locale }: CardUser,
    { teams, first, matchId }: { readonly teams: Pair; readonly first: number | null; readonly matchId: string }
): Screen => {
    const pair = `${teams[0]}-${teams[1]}`;
    const shownPair = isDefined(first)
        ? `${teamLabel(locale, view, teams[0])} <b>${first}</b> : … ${teamLabel(locale, view, teams[1])}`
        : `${teamLabel(locale, view, teams[0])} – ${teamLabel(locale, view, teams[1])}`;
    const dataOf = (value: number) =>
        isDefined(first)
            ? recordData(view.game.id, 's', pair, first, value, toShortId(matchId))
            : recordData(view.game.id, 'c', pair, value, toShortId(matchId));

    return {
        text: recordText(locale, 'goalsOf', { pair: shownPair, team: teamLabel(locale, view, teams[isDefined(first) ? 1 : 0]) }),
        keyboard: [
            ...numberRows(dataOf),
            [isDefined(first) ? button(view, locale, 'back', 'f', pair, toShortId(matchId)) : button(view, locale, 'back', 'a')]
        ]
    };
};

// With a goal limit only a few results can happen, so one tap names the whole score
export const resultCard = (
    view: GameView,
    { locale }: CardUser,
    { teams, matchId, limit }: { readonly teams: Pair; readonly matchId: string; readonly limit: number }
): Screen => {
    const pair = `${teams[0]}-${teams[1]}`;
    const steps = Array.from({ length: limit + 1 }, (_step, index) => limit - index);
    const resultButton = (left: number, right: number): MenuButton => ({
        text: scoreLabel(view, { teams, score: [left, right] }),
        callback_data: recordData(view.game.id, 's', pair, left, right, toShortId(matchId))
    });
    const wins = steps.flatMap(most => steps.filter(least => least < most).map((least): Pair => [most, least]));

    return {
        text: recordText(locale, 'whichScore', { pair: `${teamLabel(locale, view, teams[0])} – ${teamLabel(locale, view, teams[1])}` }),
        keyboard: [
            // Each side of the card belongs to one team
            ...wins.map(([most, least]) => [resultButton(most, least), resultButton(least, most)]),
            ...chunks(
                steps.filter(value => value < limit).map(value => resultButton(value, value)),
                2
            ),
            [button(view, locale, 'back', 'a'), button(view, locale, 'otherScore', 'f', pair, toShortId(matchId))]
        ]
    };
};

export const removeCard = (view: GameView, { locale }: CardUser): Screen => ({
    text: recordText(locale, 'whichRemove'),
    keyboard: [
        ...chunks(
            newestFirst(view.record.matches.map((match, index) => ({ match, number: index + 1 })))
                .slice(0, matchesRemovable)
                .map(({ match, number }) => ({
                    text: `${number}. ${scoreLabel(view, match)}`,
                    callback_data: recordData(view.game.id, 'e', toShortId(match.id))
                })),
            2
        ),
        [button(view, locale, 'back', 'a')]
    ]
});

export const agreeCard = (view: GameView, { locale, personId }: CardUser): Screen => {
    const own = view.record.waiting.filter(({ by }) => by === personId).slice(0, 10);
    const open = view.record.waiting.filter(({ by }) => by !== personId).slice(0, 10);
    const listed = (title: 'agreeTitle' | 'ownWaits', changes: readonly string[]): string[] =>
        isNotEmptyArray(changes) ? [[recordText(locale, title), ...changes.map(escapeHtml)].join('\n')] : [];
    const parts = [
        ...listed(
            'agreeTitle',
            open.map(change => changeText(locale, view, change))
        ),
        ...listed(
            'ownWaits',
            own.map(({ body }) => whatChanges(locale, view, body))
        )
    ];

    return {
        text: isNotEmptyArray(parts) ? parts.join('\n\n') : recordText(locale, 'nothingWaits'),
        keyboard: [
            // In the order of the line above: what counts now, then what is proposed
            ...open.map(({ entryId, body }) => [
                {
                    text: fitLabel(currentText(locale, view, body) ?? recordText(locale, 'keep'), buttonBudget(2)),
                    callback_data: recordData(view.game.id, 'z', toShortId(entryId))
                },
                {
                    text: fitLabel(wantedText(locale, view, body), buttonBudget(2)),
                    callback_data: recordData(view.game.id, 'y', toShortId(entryId))
                }
            ]),
            ...own.map(change => withdrawRow(view, locale, change)),
            [button(view, locale, 'ready', 'x')]
        ]
    };
};

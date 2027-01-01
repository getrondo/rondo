import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { badgeOf } from '../util/badge-of.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { fieldPrefix } from '../util/field-prefix.util.ts';
import { matchTitle } from '../util/match-title.util.ts';
import { matchTurn } from '../util/match-turn.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { scoreLabel } from '../util/score-label.util.ts';

import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { RecordCardInterface } from '../interface/record-card.interface.ts';
import type { PairType, RecordedMatchInterface } from '@rondo/board';
import type { GameViewInterface } from '@rondo/core';

type Field = RecordedMatchInterface['field'];

const question = (
    view: GameViewInterface,
    { locale }: CardUserInterface,
    {
        field,
        choice,
        fresh
    }: {
        readonly field: Field;
        readonly choice: PairType | null | undefined;
        readonly fresh: boolean;
    }
) => {
    const turn = matchTurn(view, field);
    const { position, latest } = turn;
    if (turn.waiting && !isDefined(choice)) {
        const title = recordText(locale, 'afterField', { field, other: field === 1 ? 2 : 1 });

        return { title, position, latest, row: [], score: null };
    }
    const split = view.rules.fieldCount === 2;
    const data = (op: string, ...args: readonly (string | number)[]) => recordCallback.build(view.game.id, op, ...args);
    if (isDefined(turn.ask) && !isDefined(choice)) {
        const result = scoreLabel(locale, view, turn.ask);
        const stays = recordText(locale, 'stays');
        const badges = turn.ask.teams.map(team => badgeOf(view, team)).join(' 🤝 ');
        const title = fresh ? `✅ ${result}\n<b>${stays}</b>` : recordText(locale, 'drawSaved', { result });
        const row = turn.ask.teams.map(team => ({
            text: recordText(locale, 'remains', { team: badgeOf(view, team) }),
            callback_data: data('l', team, position)
        }));

        const pitch = `<b>${fieldPrefix(locale, view, field)}${badges} ${stays}</b>`;
        return { title: split ? pitch : title, row, position, latest, score: null };
    }

    const teams = choice ?? turn.teams;
    const pair = teams.join('-');
    const answer = (team: number) => ({
        text: team === 0 ? '🤝' : badgeOf(view, team),
        callback_data: data('v', pair, team, position)
    });
    const { title, number } = matchTitle(locale, view, { teams, field });
    const text = split
        ? `${recordText(locale, 'score')} · ${recordText(locale, 'field', { field }).toLocaleLowerCase(locale)}`
        : recordText(locale, 'scoreOf', { number });

    return {
        title,
        row: [answer(teams[0]), answer(0), answer(teams[1])],
        score: { text, callback_data: data('b', pair, position) },
        position,
        latest
    };
};

interface Options {
    readonly field: Field;
    readonly teams?: PairType;
    readonly note?: string;
    readonly freshDraw?: boolean;
}

export const matchesCard = (
    view: GameViewInterface,
    user: CardUserInterface,
    { field, teams, note, freshDraw }: Options
): RecordCardInterface => {
    const { locale } = user;
    const split = view.rules.fieldCount === 2;
    const forPitch = (pitch: Field) =>
        question(view, user, {
            field: pitch,
            choice: field === pitch ? teams : null,
            fresh: field === pitch && freshDraw === true
        });
    const first = forPitch(1);
    const second = split ? forPitch(2) : null;
    const turns = isDefined(second) ? [first, second] : [first];
    const last = first.latest;
    const position = last?.field === 2 ? second?.position : first.position;
    const pending = view.record.waiting.find(({ by, body }) => by === user.personId && body.kind === 'remove');
    const removal = pending?.body.kind === 'remove' ? pending.body.targetId : null;
    const removing = view.record.matches.findIndex(match => match.id === removal);
    const undo: RecordCardInterface['keyboard'] = [];
    if (isDefined(last) && isDefined(position) && last.id !== removal) {
        const change = last.teams.map(team => badgeOf(view, team)).join(' – ');
        undo.push([{ text: recordText(locale, 'withdraw', { change }), callback_data: recordCallback.build(view.game.id, 'u', position) }]);
    }
    const close = cardButton(view, locale, ['close', 'x']);
    const choice = isDefined(teams) ? [field, teams.join('-')] : [];
    const otherPair = cardButton(view, locale, split ? ['otherPair', 'k', 'i', ...choice] : ['otherPair', 'i', 1]);
    const pair = isDefined(last) ? { ...otherPair, text: `${otherPair.text} / 🗑` } : otherPair;
    const scores = turns.map(turn => turn.score).filter(isDefined);
    const score = scores.length > 1 ? cardButton(view, locale, ['score', 'k', 'b', ...choice]) : scores[0];
    const receipt = removing === -1 ? note : recordText(locale, 'pendingRemoval', { number: removing + 1 });
    const text = turns.map(turn => turn.title);
    if (isDefined(score)) {
        text.push(recordText(locale, 'whoWonMatch'));
    }
    const answers = turns.map(turn => turn.row).filter(isNotEmptyArray);
    const rows = answers.map((row, index) =>
        row.map(button => (button.text === '🤝' && answers.length === 2 ? { ...button, text: `${index + 1} 🤝` } : button))
    );

    return {
        text: [...(isDefined(receipt) ? [receipt] : []), text.join('\n')].join('\n\n'),
        withBoard: true,
        keyboard: [...rows, isDefined(score) ? [score, pair] : [pair], ...undo, [close]]
    };
};

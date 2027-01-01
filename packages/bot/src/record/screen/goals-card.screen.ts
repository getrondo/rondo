import { isDefined } from '@rnw-community/shared';
import { toShortId, type GameViewInterface } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { choiceButton } from '../util/choice-button.util.ts';
import { goalPad } from '../util/goal-pad.util.ts';
import { nameOf } from '../util/name-of.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { withdrawRow } from '../util/withdraw-row.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const goalsCard = (
    view: GameViewInterface,
    { locale, personId }: CardUserInterface,
    { playerId, isMore }: { readonly playerId: PersonIdType; readonly isMore?: boolean }
): ScreenInterface => {
    const isOwn = playerId === personId;
    const goals = view.record.totals.get(playerId) ?? null;
    const question = isOwn ? recordText(locale, 'howMany') : recordText(locale, 'howManyOf', { name: escapeHtml(nameOf(view, playerId)) });
    const asked = view.record.waiting.find(({ by, body }) => by === personId && body.kind === 'total' && body.playerId === playerId);
    const wanted = asked?.body.kind === 'total' ? asked.body.goals : null;
    const proposed = isDefined(wanted) ? [recordText(locale, 'proposed', { now: goals ?? 0, goals: wanted })] : [];
    const saved = isOwn && isDefined(goals) && !isDefined(asked) ? recordText(locale, 'goalsSaved', { goals }) : question;
    const player = isOwn ? [] : [toShortId(playerId)];
    const more = isMore ?? (wanted ?? goals ?? 0) >= 12;
    const turn = cardButton(view, locale, [more ? 'back' : 'more', 'm', more ? 0 : 1, ...player]);
    const options = goalPad(more, value =>
        choiceButton(
            {
                text: value === wanted ? `⏳ ${value}` : String(value),
                callback_data: recordCallback.build(view.game.id, 'n', value, ...player)
            },
            value === goals
        )
    );

    return {
        text: [saved, ...proposed, ...(isDefined(goals) ? [] : [recordText(locale, 'groupGoals')])].join('\n\n'),
        keyboard: [
            ...options,
            [turn],
            ...(isDefined(asked) ? [withdrawRow(view, locale, asked)] : []),
            [cardButton(view, locale, ['otherPlayer', 'p', 0]), cardButton(view, locale, ['close', 'x'])]
        ]
    };
};

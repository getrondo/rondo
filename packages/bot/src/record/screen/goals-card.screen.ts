import { isDefined } from '@rnw-community/shared';
import { type GameViewInterface, chunks } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { choiceButton } from '../util/choice-button.util.ts';
import { nameOf } from '../util/name-of.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { withdrawRow } from '../util/withdraw-row.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

// More goals in one evening are rare
const mostAtFirst = 10;

export const goalsCard = (
    view: GameViewInterface,
    { locale, personId }: CardUserInterface,
    { playerId, isMany }: { readonly playerId: PersonIdType; readonly isMany?: boolean }
): ScreenInterface => {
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
        callback_data: recordCallback.build(view.game.id, 'm', hasMany ? 0 : 1, ...player)
    };
    const options = Array.from({ length: mostAtFirst + 1 }, (_option, index) => (hasMany ? index + mostAtFirst + 1 : index)).map(value =>
        choiceButton(
            {
                text: value === wanted ? `⏳ ${value}` : String(value),
                callback_data: recordCallback.build(view.game.id, 'n', value, ...player)
            },
            value === goals
        )
    );

    return {
        text: [saved, ...proposed].join('\n\n'),
        keyboard: [
            ...chunks(hasMany ? [turn, ...options] : [...options, turn], 6),
            ...(isDefined(asked) ? [withdrawRow(view, locale, asked)] : []),
            [cardButton(view, locale, ['otherPlayer', 'p', 0]), cardButton(view, locale, ['ready', 'x'])]
        ]
    };
};

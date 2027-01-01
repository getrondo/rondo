import { isNotEmptyString, isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { type GameViewInterface, chunks } from '@rondo/core';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { badgeOf } from '../util/badge-of.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { scoreLabel } from '../util/score-label.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { PairType } from '@rondo/board';
import type { MatchIdType } from '@rondo/contracts';

const matchesListed = 8;

export const pairsCard = (
    view: GameViewInterface,
    { locale }: CardUserInterface,
    { matchId, addedId = null, note = '' }: { readonly matchId: MatchIdType; readonly addedId?: MatchIdType | null; readonly note?: string }
): ScreenInterface => {
    const added = view.record.matches.find(({ id }) => id === addedId);
    const ordinals = view.teams.map(({ ordinal }) => ordinal);
    const known = view.record.matches
        .filter(({ id }) => id !== addedId)
        .slice(-matchesListed)
        .map(match => scoreLabel(view, match));
    const pairs = ordinals.flatMap((left, index) => ordinals.slice(index + 1).map((right): PairType => [left, right]));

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
                    callback_data: recordCallback.build(view.game.id, 'b', `${left}-${right}`, toShortId(matchId))
                })),
                3
            ),
            // Under the pairs, so that a quick next match does not hit it
            ...(isDefined(added)
                ? [
                      [
                          {
                              text: recordText(locale, 'takeBack', { match: scoreLabel(view, added) }),
                              callback_data: recordCallback.build(view.game.id, 'e', toShortId(added.id))
                          }
                      ]
                  ]
                : []),
            [
                ...(view.record.matches.some(({ id }) => id !== addedId) ? [cardButton(view, locale, ['removeMatch', 'd'])] : []),
                cardButton(view, locale, ['ready', 'x'])
            ]
        ]
    };
};

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { SessionStatusEnum } from '@rondo/contracts';
import { type SessionViewInterface, teamName } from '@rondo/core';

import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const resultOf = ({
    user,
    game,
    result,
    isChoosing,
    isUpcoming
}: {
    readonly isUpcoming: boolean;
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly result: {
        readonly teams: readonly { readonly ordinal: number; readonly rank: number | null; readonly badge: string }[];
        readonly squad: string;
    };
    readonly isChoosing: boolean;
}): { readonly line: string; readonly rows: MenuButtonInterface[][] } | null => {
    const stored = result.teams;
    const hasStarted =
        game.startsAt.getTime() <= user.now.getTime() &&
        game.status !== SessionStatusEnum.CANCELLED &&
        game.status !== SessionStatusEnum.MOVED;
    const isRanked = stored.some(entry => isDefined(entry.rank));
    const isCorrectable = !isRanked || user.now.getTime() <= game.startsAt.getTime() + 12 * 60 * 60_000;
    const base = { sessionId: game.id, version: 0, page: 0 };
    const nameAt = (index: number) => teamName(user.locale, stored[index]?.badge ?? '', index);

    if (!hasStarted || !isNotEmptyArray(stored)) {
        return null;
    }

    const winner = stored.findIndex(entry => entry.rank === 1);
    const isDraw = stored.every(entry => entry.rank === 1);
    const recorded = isDraw ? menuText(user.locale, 'recordedDraw') : menuText(user.locale, 'recordedWin', { team: nameAt(winner) });
    const choice = [
        ...Array.from({ length: Math.ceil(stored.length / 2) }, (_row, row) =>
            stored.slice(row * 2, row * 2 + 2).map((entry, index) => ({
                text: `${entry.badge} ${nameAt(row * 2 + index)}`,
                callback_data: teamsCallback.build(base, 'W', [entry.ordinal, result.squad])
            }))
        ),
        [{ text: menuText(user.locale, 'draw'), callback_data: teamsCallback.build(base, 'W', [0, result.squad]) }]
    ];
    const change = isCorrectable
        ? [[{ text: menuText(user.locale, 'changeResult'), callback_data: teamsCallback.build(base, 'W', ['c']) }]]
        : [];

    return {
        line: isRanked && !isChoosing ? recorded : menuText(user.locale, 'howPlayed'),
        rows: [
            ...(isRanked && !isChoosing ? change : choice),
            [
                { text: menuText(user.locale, 'whoPlayed'), callback_data: teamsCallback.build(base, 'e') },
                { text: menuText(user.locale, isUpcoming ? 'allGames' : 'back'), callback_data: menuCallback.build('ga') }
            ]
        ]
    };
};

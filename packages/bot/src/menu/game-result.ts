import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { teamName } from '@rondo/core/teams/lineup-post';

import { menuText } from './menu-text';
import { teamsData } from './teams/teams-callback';

import type { MenuButton, MenuUser } from './screen.interface';
import type { SessionView } from '@rondo/core/sessions/session.model';

export const gameResult = (
    user: MenuUser,
    game: SessionView,
    result: {
        readonly teams: readonly { readonly ordinal: number; readonly rank: number | null; readonly badge: string }[];
        readonly squad: string;
    },
    isChoosing: boolean
): { readonly line: string; readonly rows: MenuButton[][] } | null => {
    const stored = result.teams;
    const hasStarted = game.startsAt.getTime() <= user.now.getTime() && game.status !== 'cancelled' && game.status !== 'moved';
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
                text: `🏆 ${nameAt(row * 2 + index)}`,
                callback_data: teamsData(base, 'W', [entry.ordinal, result.squad])
            }))
        ),
        [{ text: menuText(user.locale, 'draw'), callback_data: teamsData(base, 'W', [0, result.squad]) }]
    ];
    const change = isCorrectable ? [[{ text: menuText(user.locale, 'changeResult'), callback_data: teamsData(base, 'W', ['c']) }]] : [];

    return {
        line: isRanked && !isChoosing ? recorded : menuText(user.locale, 'howPlayed'),
        rows: [
            ...(isRanked && !isChoosing ? change : choice),
            [
                { text: menuText(user.locale, 'whoPlayed'), callback_data: teamsData(base, 'e') },
                { text: menuText(user.locale, 'home_'), callback_data: 'm:h' }
            ]
        ]
    };
};

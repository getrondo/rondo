import { isDefined } from '@rnw-community/shared';

import { badges } from '../../@generic/constant/badges.constant.ts';
import { defaultColours } from '../../@generic/util/default-colours.util.ts';

import { countsOf } from './counts-of.util.ts';
import { newestFirst } from './newest-first.util.ts';

import type { ColouredRowInterface } from '../interface/coloured-row.interface.ts';
import type { BadgeColourEnum, SessionIdType } from '@rondo/contracts';

const recentGames = 50;

const order = badges.map(entry => entry.colour);

export const coloursFor = (rows: readonly ColouredRowInterface[], count: number): `${BadgeColourEnum}`[] => {
    const games = new Map<SessionIdType, Map<number, `${BadgeColourEnum}` | null>>();

    for (const row of newestFirst(rows)) {
        games.set(row.game, (games.get(row.game) ?? new Map<number, `${BadgeColourEnum}` | null>()).set(row.team, row.colour));
    }

    const worn = Array.from(games.values(), teams => ({
        size: teams.size,
        colours: new Set([...teams.values()].filter(colour => isDefined(colour)))
    }));
    const sets = worn
        .filter(({ size, colours }) => size === count && colours.size === count)
        .slice(0, recentGames)
        .map(({ colours }) => order.filter(colour => colours.has(colour)));
    const [usual] = countsOf(sets.map(colours => colours.join(',')));
    const ranked = countsOf(worn.slice(0, recentGames).flatMap(({ colours }) => order.filter(colour => colours.has(colour)))).map(
        ([colour]) => colour
    );

    return defaultColours(count, sets.find(colours => colours.join(',') === usual?.[0]) ?? ranked);
};

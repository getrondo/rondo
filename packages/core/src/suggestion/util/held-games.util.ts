import { isDefined } from '@rnw-community/shared';

import { heldStatuses } from '../constant/held-statuses.constant.ts';

import { latestFirst } from './latest-first.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

export const heldGames = (games: readonly PastGameInterface[]): PastGameInterface[] => {
    const merged = new Map<string, PastGameInterface>();

    for (const game of games.filter(entry => heldStatuses.has(entry.status) && isDefined(entry.venueId))) {
        const key = `${game.localDate}|${game.venueId}|${game.localTime}`;
        const known = merged.get(key);
        merged.set(key, isDefined(known) ? { ...known, chatIds: [...new Set([...(known.chatIds ?? []), ...(game.chatIds ?? [])])] } : game);
    }

    return latestFirst([...merged.values()]);
};

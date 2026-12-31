import type { PastGameInterface } from '../interface/past-game.interface.ts';

export const latestFirst = (games: readonly PastGameInterface[]) =>
    games.toSorted((left, right) => `${right.localDate}${right.localTime}`.localeCompare(`${left.localDate}${left.localTime}`));

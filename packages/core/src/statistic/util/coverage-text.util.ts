import { countOf } from '../../@generic/util/count-of.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

interface Coverage {
    readonly playedGames: number;
    readonly gamesWithSquad: number;
    readonly gamesWithPoll: number;
}

export const coverageText = (locale: LocaleEnum, { playedGames, gamesWithSquad, gamesWithPoll }: Coverage): string => {
    const games = countOf(locale, 'games', playedGames);
    return {
        uk: `Усього ${games}: з опитуванням — ${gamesWithPoll}, з опублікованим складом — ${gamesWithSquad}.`,
        en: `${games} in total. With polls: ${gamesWithPoll}. With published teams: ${gamesWithSquad}.`,
        de: `Insgesamt ${games}. Mit Umfrage: ${gamesWithPoll}. Mit veröffentlichten Teams: ${gamesWithSquad}.`
    }[locale];
};

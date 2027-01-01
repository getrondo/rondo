import { LocaleEnum } from '@rondo/contracts';

import { countLabel } from '../../@generic/util/count-label.util.ts';

interface Coverage {
    readonly playedGames: number;
    readonly gamesWithSquad: number;
    readonly gamesWithPoll: number;
}

export const coverageText = (locale: LocaleEnum, { playedGames, gamesWithSquad, gamesWithPoll }: Coverage): string => {
    const label = (count: number): string => countLabel(locale, 'games', count);

    return locale === LocaleEnum.UK
        ? `Усього ${label(playedGames)}: з опитуванням — ${gamesWithPoll}, з опублікованим складом — ${gamesWithSquad}.`
        : `Всего ${label(playedGames)}: с опросом — ${gamesWithPoll}, с опубликованным составом — ${gamesWithSquad}.`;
};

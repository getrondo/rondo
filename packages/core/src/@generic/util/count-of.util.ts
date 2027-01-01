import type { LocaleEnum } from '@rondo/contracts';

type Unit = 'field' | 'team' | 'place' | 'games' | 'player' | 'vote';

interface Forms {
    readonly one: string;
    readonly few?: string;
    readonly other: string;
}

const nouns: Readonly<Record<LocaleEnum, Record<Unit, Forms>>> = {
    uk: {
        vote: { one: 'голос', few: 'голоси', other: 'голосів' },
        player: { one: 'гравець', few: 'гравці', other: 'гравців' },
        team: { one: 'команда', few: 'команди', other: 'команд' },
        field: { one: 'поле', few: 'поля', other: 'полів' },
        place: { one: 'місце', few: 'місця', other: 'місць' },
        games: { one: 'гра', few: 'гри', other: 'ігор' }
    },
    en: {
        vote: { one: 'vote', other: 'votes' },
        player: { one: 'player', other: 'players' },
        team: { one: 'team', other: 'teams' },
        field: { one: 'pitch', other: 'pitches' },
        place: { one: 'spot', other: 'spots' },
        games: { one: 'game', other: 'games' }
    },
    de: {
        vote: { one: 'Zusage', other: 'Zusagen' },
        player: { one: 'Spieler', other: 'Spieler' },
        team: { one: 'Team', other: 'Teams' },
        field: { one: 'Spielfeld', other: 'Spielfelder' },
        place: { one: 'Platz', other: 'Plätze' },
        games: { one: 'Spiel', other: 'Spiele' }
    }
};

export const countOf = (locale: LocaleEnum, unit: Unit, count: number): string => {
    const form = new Intl.PluralRules(locale).select(count);
    const word = nouns[locale][unit];
    const label = form === 'one' || form === 'few' ? word[form] : word.other;
    return `${count} ${label ?? word.other}`;
};

import type { LocaleEnum } from '@rondo/contracts';

const countedNouns: Readonly<Record<LocaleEnum, Record<'field' | 'place' | 'player' | 'team', Readonly<Record<string, string>>>>> = {
    uk: {
        player: { one: 'гравець', few: 'гравці', many: 'гравців' },
        team: { one: 'команда', few: 'команди', many: 'команд' },
        field: { one: 'поле', few: 'поля', many: 'полів' },
        place: { one: 'місце', few: 'місця', many: 'місць' }
    },
    ru: {
        player: { one: 'игрок', few: 'игрока', many: 'игроков' },
        team: { one: 'команда', few: 'команды', many: 'команд' },
        field: { one: 'поле', few: 'поля', many: 'полей' },
        place: { one: 'место', few: 'места', many: 'мест' }
    }
};

export const countOf = (locale: LocaleEnum, noun: 'field' | 'place' | 'player' | 'team', count: number): string =>
    `${count} ${countedNouns[locale][noun][new Intl.PluralRules(locale).select(count)] ?? ''}`;

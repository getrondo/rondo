import { isDefined } from '@rnw-community/shared';

import type { LocaleEnum } from '@rondo/contracts';

const weekdays: Readonly<Record<`${LocaleEnum}`, readonly string[]>> = {
    uk: ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
    ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
};

const cancelReasons: Readonly<Record<`${LocaleEnum}`, Readonly<Record<string, string>>>> = {
    uk: {
        weather: 'погода',
        low_turnout: 'мало гравців',
        venue: 'поле недоступне',
        holiday: 'свято',
        organizer: 'рішення організатора',
        other: 'інше'
    },
    ru: {
        weather: 'погода',
        low_turnout: 'мало игроков',
        venue: 'поле недоступно',
        holiday: 'праздник',
        organizer: 'решение организатора',
        other: 'другое'
    }
};

const countedNouns: Readonly<Record<`${LocaleEnum}`, Record<'field' | 'place' | 'team', Readonly<Record<string, string>>>>> = {
    uk: {
        team: { one: 'команда', few: 'команди', many: 'команд' },
        field: { one: 'поле', few: 'поля', many: 'полів' },
        place: { one: 'місце', few: 'місця', many: 'місць' }
    },
    ru: {
        team: { one: 'команда', few: 'команды', many: 'команд' },
        field: { one: 'поле', few: 'поля', many: 'полей' },
        place: { one: 'место', few: 'места', many: 'мест' }
    }
};

const catalogue = {
    uk: {
        pollIn: '✅ Граю',
        pollOut: '❌ Не граю',
        changed: '📢 Зміни',
        cancelled: '❌ Скасовано',
        reason: 'Причина',
        promoted: 'звільнилося місце — ти в складі!',
        lineups: 'Склади',
        confirm: '✅ Так',
        reject: '❌ Ні',
        confirmQuestion: 'Підтвердити?',
        done: 'Виконано ✅',
        rejected: 'Скасовано, нічого не змінено.',
        expired: 'Час на підтвердження минув.',
        notAdmin: 'Привіт! Я Rondo, бот футбольної спільноти. Поки що я працюю з адміністраторами.',
        adminGreeting:
            'Привіт! Я Rondo. Пиши звичайними словами, наприклад:\n• хто найчастіше грав цього місяця?\n• створи гру в пʼятницю о 19:30 на Park, 18 місць\n• перенеси суботню гру на неділю\n• розбий на 2 команди тих, хто записався на сьогодні',
        forwardHint: '↪️ Перешли це в групу.',
        minimumWord: 'Мінімум',
        minimumShort: 'Мін.',
        maximumShort: 'Макс.',
        playFrom: 'Граємо від',
        placesWord: 'Місць',
        timeWord: 'Час',
        dayWord: 'День',
        placeWord: 'Місце'
    },
    ru: {
        pollIn: '✅ Играю',
        pollOut: '❌ Не играю',
        changed: '📢 Изменения',
        cancelled: '❌ Отменено',
        reason: 'Причина',
        promoted: 'освободилось место — ты в составе!',
        lineups: 'Составы',
        confirm: '✅ Да',
        reject: '❌ Нет',
        confirmQuestion: 'Подтвердить?',
        done: 'Готово ✅',
        rejected: 'Отменено, ничего не изменено.',
        expired: 'Время на подтверждение истекло.',
        notAdmin: 'Привет! Я Rondo, бот футбольного сообщества. Пока я работаю с администраторами.',
        adminGreeting:
            'Привет! Я Rondo. Пиши обычными словами, например:\n• кто чаще всех играл в этом месяце?\n• создай игру в пятницу в 19:30 на Park, 18 мест\n• перенеси субботнюю игру на воскресенье\n• раздели на 2 команды записавшихся на сегодня',
        forwardHint: '↪️ Перешли это в группу.',
        minimumWord: 'Минимум',
        minimumShort: 'Мин.',
        maximumShort: 'Макс.',
        playFrom: 'Играем от',
        placesWord: 'Мест',
        timeWord: 'Время',
        dayWord: 'День',
        placeWord: 'Место'
    }
} as const satisfies Record<`${LocaleEnum}`, Record<string, string>>;

export type MessageKey = keyof (typeof catalogue)['uk'];

export const text = (locale: `${LocaleEnum}`, key: MessageKey): string => catalogue[locale][key];

export const cancelReasonText = (locale: `${LocaleEnum}`, reason: string): string => cancelReasons[locale][reason] ?? reason;

export const countOf = (locale: `${LocaleEnum}`, noun: 'field' | 'place' | 'team', count: number): string =>
    `${count} ${countedNouns[locale][noun][new Intl.PluralRules(locale).select(count)] ?? ''}`;

export const formatSessionLabel = (
    locale: `${LocaleEnum}`,
    input: { readonly localDate: string; readonly localTime: string; readonly venueName?: string | null }
): string => {
    const [, month = '', day = ''] = input.localDate.split('-');
    const weekday = weekdays[locale][new Date(`${input.localDate}T12:00:00Z`).getUTCDay()] ?? '';
    const venue = isDefined(input.venueName) ? ` · ${input.venueName}` : '';

    return `${weekday} ${day}.${month} ${input.localTime}${venue}`;
};

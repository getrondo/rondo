import type { LocaleEnum } from '@rondo/contracts';

export const catalogue = {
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

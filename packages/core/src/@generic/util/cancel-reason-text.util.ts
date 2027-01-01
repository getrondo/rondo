import type { LocaleEnum, CancelReasonEnum } from '@rondo/contracts';

const cancelReasons: Readonly<Record<LocaleEnum, Readonly<Record<CancelReasonEnum, string>>>> = {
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

export const cancelReasonText = (locale: LocaleEnum, reason: CancelReasonEnum): string => cancelReasons[locale][reason];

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
    en: {
        weather: 'weather',
        low_turnout: 'too few players',
        venue: 'pitch unavailable',
        holiday: 'holiday',
        organizer: 'organiser’s decision',
        other: 'other'
    },
    de: {
        weather: 'Wetter',
        low_turnout: 'zu wenige Spieler',
        venue: 'Platz nicht verfügbar',
        holiday: 'Feiertag',
        organizer: 'Entscheidung des Organisators',
        other: 'Sonstiges'
    }
};

export const cancelReasonText = (locale: LocaleEnum, reason: CancelReasonEnum): string => cancelReasons[locale][reason];

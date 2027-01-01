import { helperDay } from '@rondo/core';

import { menuText } from './menu-text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

const on = ['неділю', 'понеділок', 'вівторок', 'середу', 'четвер', 'п’ятницю', 'суботу'];

const genitive = ['неділі', 'понеділка', 'вівторка', 'середи', 'четверга', 'п’ятниці', 'суботи'];

const weekdayForms = (locale: LocaleEnum, day: number) => {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + day));
    const next = (day > 0 && day < 3) || day === 4 ? 'Наступного' : 'Наступної';
    return {
        uk: { every: `що${genitive[day]}`, on: on[day] ?? '', next: `${next} ${genitive[day]}` },
        en: { every: `every ${weekday}`, on: `${weekday}s`, next: `next ${weekday}` },
        de: { every: `jeden ${weekday}`, on: weekday, next: `Nächsten ${weekday}` }
    }[locale];
};

export const signupLabel = (locale: LocaleEnum, day: number) => {
    const helper = day === helperDay;
    const forms = weekdayForms(locale, day);
    const label = menuText(locale, helper ? 'signupHelper' : 'signupWeekly', forms);
    return {
        label,
        enabled: menuText(locale, helper ? 'signupHelpOn' : 'signupWeekOn', forms),
        disabled: menuText(locale, helper ? 'signupHelpOff' : 'signupWeekOff'),
        resumed: menuText(locale, helper ? 'signupHelpAgain' : 'signupWeekAgain', forms),
        again: helper ? menuText(locale, 'signupAgain') : `🔁 ${label}`,
        nextTime: menuText(locale, 'signupNext', forms),
        on: forms.on
    };
};

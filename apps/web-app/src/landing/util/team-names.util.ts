import type { LocaleEnum } from '@rondo/contracts';

const names = {
    uk: ['Червоні', 'Зелені', 'Сині', 'Білі', 'Жовті'],
    en: ['Red', 'Green', 'Blue', 'White', 'Yellow'],
    de: ['Rot', 'Grün', 'Blau', 'Weiß', 'Gelb']
} as const;

export const teamNames = (locale: LocaleEnum) => names[locale];

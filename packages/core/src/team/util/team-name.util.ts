import { isDefined } from '@rnw-community/shared';

import { badgeOfEmoji } from '../../@generic/util/badge-of-emoji.util.ts';
import { lineupWords } from '../constant/lineup-words.constant.ts';

import type { BadgeColourEnum, LocaleEnum } from '@rondo/contracts';

const teamNames: Readonly<Record<LocaleEnum, Readonly<Record<BadgeColourEnum, string>>>> = {
    uk: { red: 'Червоні', blue: 'Сині', green: 'Зелені', yellow: 'Жовті', white: 'Білі', orange: 'Помаранчеві' },
    en: { red: 'Red', blue: 'Blue', green: 'Green', yellow: 'Yellow', white: 'White', orange: 'Orange' },
    de: { red: 'Rot', blue: 'Blau', green: 'Grün', yellow: 'Gelb', white: 'Weiß', orange: 'Orange' }
};

export const teamName = (locale: LocaleEnum, badge: string, index: number): string => {
    const colour = badgeOfEmoji(badge)?.colour;

    return isDefined(colour) ? teamNames[locale][colour] : `${lineupWords[locale].team} ${index + 1}`;
};

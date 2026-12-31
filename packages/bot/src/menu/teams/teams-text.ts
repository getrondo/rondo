import { teamsTextRu } from './teams-text-ru';
import { teamsTextUk } from './teams-text-uk';

import type { LocaleEnum } from '@rondo/contracts';

const catalogue = { uk: teamsTextUk, ru: teamsTextRu } as const satisfies Record<`${LocaleEnum}`, Record<string, string>>;

export type TeamsKey = keyof (typeof catalogue)['uk'];

export const teamsText = (locale: `${LocaleEnum}`, key: TeamsKey, values: Readonly<Record<string, string | number>> = {}): string =>
    catalogue[locale][key].replaceAll(/\{(\w+)\}/gu, (placeholder, name: string) => String(values[name] ?? placeholder));

export const teamsCount = (locale: `${LocaleEnum}`, count: number): string => {
    const few = count >= 2 && count <= 4;

    return locale === 'ru' ? `${count} ${few ? 'команды' : 'команд'}` : `${count} ${few ? 'команди' : 'команд'}`;
};

const towards: Readonly<Record<`${LocaleEnum}`, Readonly<Record<string, string>>>> = {
    uk: { '🔴': 'до Червоних', '🔵': 'до Синіх', '🟢': 'до Зелених', '🟡': 'до Жовтих', '⚪': 'до Білих', '🟠': 'до Помаранчевих' },
    ru: { '🔴': 'к Красным', '🔵': 'к Синим', '🟢': 'к Зелёным', '🟡': 'к Жёлтым', '⚪': 'к Белым', '🟠': 'к Оранжевым' }
};

const ofTeam: Readonly<Record<`${LocaleEnum}`, Readonly<Record<string, string>>>> = {
    uk: { '🔴': 'Червоних', '🔵': 'Синіх', '🟢': 'Зелених', '🟡': 'Жовтих', '⚪': 'Білих', '🟠': 'Помаранчевих' },
    ru: { '🔴': 'Красных', '🔵': 'Синих', '🟢': 'Зелёных', '🟡': 'Жёлтых', '⚪': 'Белых', '🟠': 'Оранжевых' }
};

// «Червоних 6», «в Червоних»: the plural form a count or a place takes, else the team's own name
export const teamOf = (locale: `${LocaleEnum}`, badge: string, fallback: string): string => ofTeam[locale][badge] ?? fallback;

export const towardsTeam = (locale: `${LocaleEnum}`, badge: string): string => `➡️ ${towards[locale][badge] ?? badge}`;

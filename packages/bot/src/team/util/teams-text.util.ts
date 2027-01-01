import { teamsTextDe } from '../constant/teams-text-de.constant.ts';
import { teamsTextEn } from '../constant/teams-text-en.constant.ts';
import { teamsTextUk } from '../constant/teams-text-uk.constant.ts';

import type { LocaleEnum } from '@rondo/contracts';

const catalogue = { uk: teamsTextUk, en: teamsTextEn, de: teamsTextDe } as const satisfies Record<
    LocaleEnum,
    Record<keyof typeof teamsTextUk, string>
>;

type TeamsKeyType = keyof (typeof catalogue)['uk'];

export const teamsText = (locale: LocaleEnum, key: TeamsKeyType, values: Readonly<Record<string, string | number>> = {}): string =>
    catalogue[locale][key].replaceAll(/\{(\w+)\}/gu, (placeholder, name: string) => String(values[name] ?? placeholder));

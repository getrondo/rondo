import { teamsTextRu } from '../constant/teams-text-ru.constant.ts';
import { teamsTextUk } from '../constant/teams-text-uk.constant.ts';

import type { LocaleEnum } from '@rondo/contracts';

const catalogue = { uk: teamsTextUk, ru: teamsTextRu } as const satisfies Record<`${LocaleEnum}`, Record<string, string>>;

type TeamsKeyType = keyof (typeof catalogue)['uk'];

export const teamsText = (locale: `${LocaleEnum}`, key: TeamsKeyType, values: Readonly<Record<string, string | number>> = {}): string =>
    catalogue[locale][key].replaceAll(/\{(\w+)\}/gu, (placeholder, name: string) => String(values[name] ?? placeholder));

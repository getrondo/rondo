import { setupI18n } from '@lingui/core';
import { setI18n } from '@lingui/react/server';
import { cache } from 'react';

import { messages as deClient } from '../../../locales/de/client.ts';
import { messages as de } from '../../../locales/de/server.ts';
import { messages as enClient } from '../../../locales/en/client.ts';
import { messages as en } from '../../../locales/en/server.ts';
import { messages as ukClient } from '../../../locales/uk/client.ts';
import { messages as uk } from '../../../locales/uk/server.ts';

import type { LocaleEnum } from '@rondo/contracts';

const server = { uk, en, de };
const client = { uk: ukClient, en: enClient, de: deClient };

export const setupServerI18n = cache((locale: LocaleEnum) => {
    const i18n = setupI18n({ locale, messages: { [locale]: server[locale] } });
    setI18n(i18n);
    return client[locale];
});

import { isNotEmptyArray } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { teamsText } from './teams-text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const queueLine = (locale: `${LocaleEnum}`, waiting: readonly string[]): string[] =>
    isNotEmptyArray(waiting)
        ? [teamsText(locale, 'queue', { names: escapeHtml(waiting.map((name, index) => `${index + 1}. ${name}`).join(', ')) })]
        : [];

import { text } from '@rondo/core';

import { languageButton } from '../util/language-button.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const memberScreen = (locale: LocaleEnum) => ({ text: text(locale, 'notAdmin'), keyboard: [[languageButton(locale)]] });

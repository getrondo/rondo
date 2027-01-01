import { recordWordsDe } from './record-words-de.constant.ts';
import { recordWordsEn } from './record-words-en.constant.ts';
import { recordWordsUk } from './record-words-uk.constant.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const words = { uk: recordWordsUk, en: recordWordsEn, de: recordWordsDe } as const satisfies Record<
    LocaleEnum,
    Record<keyof typeof recordWordsUk, string>
>;

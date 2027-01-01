import { words } from '../constant/words.constant.ts';

import type { RecordKeyType } from '../type/record-key.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const recordText = (locale: `${LocaleEnum}`, key: RecordKeyType, values: Readonly<Record<string, string | number>> = {}): string =>
    Object.entries(values).reduce<string>((text, [name, value]) => text.replaceAll(`{${name}}`, () => String(value)), words[locale][key]);

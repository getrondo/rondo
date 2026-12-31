import { catalogue } from '../constant/catalogue.constant.ts';

import type { MessageKeyType } from '../type/message-key.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const text = (locale: `${LocaleEnum}`, key: MessageKeyType): string => catalogue[locale][key];

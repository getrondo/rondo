import { LocaleEnum } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const isLocale = Schema.is(Schema.Enum(LocaleEnum));

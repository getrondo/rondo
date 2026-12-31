import { like } from 'drizzle-orm';

import { keyPrefix } from '../constant/key-prefix.constant.ts';

import type { personAlias, telegramAuthor } from '@rondo/db';

export const isErasedKey = (column: typeof personAlias.aliasNorm | typeof telegramAuthor.displayName) => like(column, `${keyPrefix}%`);

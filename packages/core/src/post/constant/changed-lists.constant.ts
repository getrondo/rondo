import * as Context from 'effect/Context';

import type { SessionIdType } from '@rondo/contracts';

// Only the outermost transaction can safely flush these edits to Telegram
export const ChangedLists = Context.Reference<Set<SessionIdType> | null>('@rondo/core/ChangedLists', { defaultValue: () => null });

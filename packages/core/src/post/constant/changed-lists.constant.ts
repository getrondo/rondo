import * as Context from 'effect/Context';

// Only the outermost transaction can safely flush these edits to Telegram
export const ChangedLists = Context.Reference<Set<string> | null>('@rondo/core/ChangedLists', { defaultValue: () => null });

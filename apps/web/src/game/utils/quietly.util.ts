import * as Effect from 'effect/Effect';

import type * as Option from 'effect/Option';

// A phone can block its storage, and even reading it fails then
export const quietly = <Value>(step: () => Value): Option.Option<Value> => Effect.runSync(Effect.option(Effect.try(step)));

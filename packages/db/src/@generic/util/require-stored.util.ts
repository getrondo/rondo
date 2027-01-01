import * as Effect from 'effect/Effect';

// A write or a required lookup must have produced the row before its id is used
export const requireStored = <Value>(value: Value) => Effect.orDie(Effect.fromNullishOr(value));

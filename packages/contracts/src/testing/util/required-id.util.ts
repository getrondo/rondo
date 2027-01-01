import * as Option from 'effect/Option';

export const requiredId = <Value extends string | null | undefined>(value: Value) => Option.getOrThrow(Option.fromNullishOr(value));

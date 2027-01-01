import * as Option from 'effect/Option';

// A phone can block its storage, and even reading it fails then
export const quietly = <Value>(step: () => Value): Option.Option<Value> => Option.liftThrowable(step)();

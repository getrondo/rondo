import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../error/action-failed.error.ts';

export const refusedAsNone = <Value, Failure, Requirements>(effect: Effect.Effect<Value, Failure | ActionFailedError, Requirements>) =>
    effect.pipe(
        Effect.asSome,
        Effect.catchIf(Schema.is(ActionFailedError), () => Effect.succeed(Option.none<Value>()))
    );

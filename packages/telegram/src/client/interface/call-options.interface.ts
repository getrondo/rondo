import type * as Effect from 'effect/Effect';

export interface CallOptionsInterface<Failure = never, Requirements = never> {
    readonly maxWaitSeconds?: number;
    // Runs again before every later attempt, and its failure stops the call
    readonly guard?: Effect.Effect<unknown, Failure, Requirements>;
}

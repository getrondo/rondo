import * as Effect from 'effect/Effect';

// Safari can block on first draw. Fall back to normal rendering if parallel compilation is unavailable
export function prepareShaders<Failure>(compile: Effect.Effect<unknown, Failure>, resume: () => void) {
    return compile.pipe(Effect.timeoutOption('4 seconds'), Effect.ignore, Effect.andThen(Effect.sync(resume)));
}

import * as Option from 'effect/Option';

export const lookupId = <Id>(ids: ReadonlyMap<string, Id | undefined>, key: string | undefined): Id | undefined =>
    Option.fromNullishOr(key).pipe(
        Option.flatMapNullishOr(value => ids.get(value)),
        Option.getOrUndefined
    );

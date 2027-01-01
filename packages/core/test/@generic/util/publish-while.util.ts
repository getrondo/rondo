import { TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';

import { publishPlanned } from './publish-planned.util.ts';

import type { SessionIdType, CommunityIdType } from '@rondo/contracts';

// The competing write ends before the first send starts
export const publishWhile = Effect.fn('test.publishWhile')(function* <Value, Failure, Requirements>(
    target: { readonly communityId: CommunityIdType; readonly sessionId: SessionIdType },
    during: Effect.Effect<Value, Failure, Requirements>
) {
    const context = yield* Effect.context<Requirements>();
    const telegram = yield* TelegramService;
    const once = yield* Effect.cached(during.pipe(Effect.provide(context)));
    const published = yield* publishPlanned(target).pipe(
        Effect.provideService(TelegramService, {
            ...telegram,
            call: (method, request) => Effect.exit(once).pipe(Effect.andThen(telegram.call(method, request)))
        }),
        Effect.result
    );

    return { published, during: yield* Effect.exit(once) };
});

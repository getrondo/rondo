import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { community, DbService } from '../../src/index.ts';
import { testDbLayer } from '../../src/testing.ts';

layer(testDbLayer)('community lock', it => {
    it.effect('rolls a nested write back with its outer transaction', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'nested-lock';
            const insert = Effect.gen(function* () {
                const nested = yield* DbService;
                yield* nested.insert(community).values({ slug, name: slug });
            });
            const result = yield* db
                .withCommunityLock({ slug }, db.withCommunityLock({ slug }, insert).pipe(Effect.andThen(Effect.fail('rollback'))))
                .pipe(Effect.flip);

            const rows = yield* db.select().from(community).where(eq(community.slug, slug));

            expect(result).toBe('rollback');
            expect(rows).toEqual([]);
        })
    );
});

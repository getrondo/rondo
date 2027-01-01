import { expect, layer } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { DbService } from '../../src/index.ts';
import { testDbLayer } from '../../src/testing.ts';

layer(testDbLayer, { timeout: 60_000 })('processed updates', it => {
    it.effect('accepts claims from the previous bot without a guest session id', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const { rows } = yield* db.execute(sql`
                insert into comms.processed_update (update_id, at) values (159, now())
                returning attempts, done_at, guest_session_id, typed_reply
            `);
            expect(rows).toEqual([{ attempts: 1, done_at: null, guest_session_id: null, typed_reply: null }]);
        })
    );
});

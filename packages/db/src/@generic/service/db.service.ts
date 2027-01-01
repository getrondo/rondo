import * as PgClient from '@effect/sql-pg/PgClient';
import { sql } from 'drizzle-orm';
import * as PgDrizzle from 'drizzle-orm/effect-postgres';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { CommunityIdType } from '@rondo/contracts';

type Community = { readonly id: CommunityIdType } | { readonly slug: string; readonly historyImport?: boolean };

export class DbService extends Context.Service<DbService>()('@rondo/db/DbService', {
    make: Effect.gen(function* () {
        const db = yield* PgDrizzle.makeWithDefaults();
        // SET LOCAL also covers calls joining this transaction, without changing the pooled connection
        const begin = db.transaction.bind(db);
        const transaction: typeof db.transaction = (work, config) =>
            begin(
                tx =>
                    Effect.gen(function* () {
                        const active = yield* Effect.serviceOption(db.$client.transactionService);
                        if (active._tag === 'Some' && active.value[1] === 0) {
                            yield* db.$client`set local lock_timeout = '2s'`;
                        }
                        return yield* work(tx);
                    }),
                config
            );
        const withCommunityLock = Effect.fn('DbService.withCommunityLock')(function* <Value, Failure, Requirements>(
            community: Community,
            effect: Effect.Effect<Value, Failure, Requirements>
        ) {
            const slug =
                'slug' in community ? sql`${community.slug}` : sql`(select slug from org.community where id = ${community.id}::uuid)`;

            const run = 'slug' in community && community.historyImport === true ? begin : transaction;
            return yield* run(() =>
                db
                    .execute(sql`select pg_advisory_xact_lock(hashtextextended('rondo.community:' || ${slug}, 0))`)
                    .pipe(Effect.andThen(effect))
            );
        });

        return Object.assign(db, { transaction, withCommunityLock });
    })
}) {
    static readonly layerWithoutClient = Layer.effect(DbService, DbService.make);

    static readonly clientLayer = PgClient.layerConfig({ url: Config.Redacted('DATABASE_URL') });

    static readonly layer = DbService.layerWithoutClient.pipe(Layer.provide(DbService.clientLayer));
}

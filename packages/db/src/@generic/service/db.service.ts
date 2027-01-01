import * as PgClient from '@effect/sql-pg/PgClient';
import { sql } from 'drizzle-orm';
import * as PgDrizzle from 'drizzle-orm/effect-postgres';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { CommunityIdType } from '@rondo/contracts';

type Community = { readonly id: CommunityIdType } | { readonly slug: string };

export class DbService extends Context.Service<DbService>()('@rondo/db/DbService', {
    make: Effect.gen(function* () {
        const db = yield* PgDrizzle.makeWithDefaults();
        const withCommunityLock = Effect.fn('DbService.withCommunityLock')(function* <Value, Failure, Requirements>(
            community: Community,
            effect: Effect.Effect<Value, Failure, Requirements>
        ) {
            const slug =
                'slug' in community ? sql`${community.slug}` : sql`(select slug from org.community where id = ${community.id}::uuid)`;

            return yield* db.transaction(() =>
                db
                    .execute(sql`select pg_advisory_xact_lock(hashtextextended('rondo.community:' || ${slug}, 0))`)
                    .pipe(Effect.andThen(effect))
            );
        });

        return Object.assign(db, { withCommunityLock });
    })
}) {
    static readonly layerWithoutClient = Layer.effect(DbService, DbService.make);

    static readonly clientLayer = PgClient.layerConfig({ url: Config.Redacted('DATABASE_URL') });

    static readonly layer = DbService.layerWithoutClient.pipe(Layer.provide(DbService.clientLayer));
}

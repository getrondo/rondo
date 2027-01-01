import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, layer } from '@effect/vitest';
import { CommunityIdSchema, MembershipStatusEnum, PersonIdSchema } from '@rondo/contracts';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/effect-postgres/migrator';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { migrationsFolder } from '../../src/@generic/constant/migrations-folder.constant.ts';
import { pgliteLayer } from '../../src/@generic/layer/pglite.layer.ts';
import { openPglite } from '../../src/@generic/provider/open-pglite.provider.ts';
import { DbService, membership } from '../../src/index.ts';
import { runMigrations } from '../../src/migration.ts';

const dropMigration = '20261125162626_drop_unused_tables';
const droppedTables = [
    ...readFileSync(join(migrationsFolder, dropMigration, 'migration.sql'), 'utf8').matchAll(/DROP TABLE (?<table>[^;]+);/gu)
].map(({ groups }) => groups?.table ?? '');

const migrateToPrevious = Effect.fn('test.migrateToPrevious')(function* () {
    const db = yield* DbService;
    const folder = yield* Effect.acquireRelease(
        Effect.sync(() => mkdtempSync(join(tmpdir(), 'rondo-migrations-'))),
        path => Effect.sync(() => rmSync(path, { recursive: true }))
    );
    for (const name of readdirSync(migrationsFolder).filter(migration => migration < dropMigration)) {
        cpSync(join(migrationsFolder, name), join(folder, name), { recursive: true });
    }
    yield* migrate(db, { migrationsFolder: folder, migrationsSchema: 'drizzle', migrationsTable: 'migrations' });
});

const existingTables = Effect.fn('test.existingTables')(function* () {
    const db = yield* DbService;
    let existing = 0;
    for (const table of droppedTables) {
        const { rows } = yield* db.execute<{ readonly found: boolean }>(sql`select to_regclass(${table}) is not null as found`);
        existing += rows[0]?.found === true ? 1 : 0;
    }

    return existing;
});

layer(Layer.unwrap(Effect.map(openPglite(), pgliteLayer)), { timeout: 120_000 })('drop of the unused tables', it => {
    it.effect('refuses while any of them has a row, then drops them and keeps the rest', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            yield* migrateToPrevious();
            // The schema of today has columns the tables of that migration do not have
            const people = yield* db.execute<{ readonly id: string }>(
                sql`insert into identity.person (id, display_name)
                    values (gen_random_uuid(), 'Kept'), (gen_random_uuid(), 'Merged') returning id`
            );
            const [kept, merged] = yield* Schema.decodeUnknownEffect(Schema.Tuple([PersonIdSchema, PersonIdSchema]))(
                people.rows.map(({ id }) => id)
            );
            const home = yield* db.execute<{ readonly id: string }>(
                sql`insert into org.community (id, slug, name) values (gen_random_uuid(), 'home', 'Home') returning id`
            );
            const communityId = yield* Schema.decodeUnknownEffect(CommunityIdSchema)(home.rows[0]?.id);
            yield* db.insert(membership).values([
                { communityId, personId: kept, status: MembershipStatusEnum.LEFT },
                { communityId, personId: merged }
            ]);

            // Without foreign key checks every table can be filled alone
            yield* db.execute(sql`set session_replication_role = replica`);
            for (const table of droppedTables) {
                const { rows: columns } = yield* db.execute<{ readonly column: string; readonly value: string }>(sql`
                    select quote_ident(att.attname) as column,
                        case
                            when typ.typtype = 'e' then quote_literal((select enumlabel from pg_enum where enumtypid = typ.oid limit 1))
                            when typ.typname = 'uuid' then 'gen_random_uuid()'
                            when typ.typname in ('timestamptz', 'date') then 'now()'
                            when typ.typname = 'tstzrange' then quote_literal('(,)')
                            when typ.typname in ('json', 'jsonb') then quote_literal('{}')
                            else quote_literal('1')
                        end as value
                    from pg_attribute att join pg_type typ on typ.oid = att.atttypid
                    where att.attrelid = ${table}::regclass and att.attnum > 0 and att.attnotnull and not att.atthasdef`);
                yield* db.execute(
                    sql.raw(
                        `insert into ${table} (${columns.map(({ column }) => column).join(', ')}) values (${columns.map(({ value }) => value).join(', ')})`
                    )
                );
                const refused = yield* Effect.exit(runMigrations());
                yield* db.execute(sql.raw(`delete from ${table}`));

                expect(Exit.isFailure(refused)).toBe(true);
                expect(String(refused)).toContain(`table ${table} is not empty`);
                const remaining = yield* existingTables();
                expect(remaining).toBe(droppedTables.length);
            }
            yield* db.execute(sql`set session_replication_role = default`);

            yield* runMigrations();
            yield* db.execute(sql`select identity.merge_person(${merged}::uuid, ${kept}::uuid)`);
            const memberships = yield* db.select({ personId: membership.personId, status: membership.status }).from(membership);

            expect(droppedTables).toHaveLength(30);
            const remaining = yield* existingTables();
            expect(remaining).toBe(0);
            expect(memberships).toEqual([{ personId: kept, status: 'active' }]);
        })
    );
});

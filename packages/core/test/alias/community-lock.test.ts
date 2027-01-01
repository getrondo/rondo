import { expect, layer } from '@effect/vitest';
import { LocaleEnum, MembershipStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, lineupEntry } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';
import * as Tracer from 'effect/Tracer';

import { AliasLinkService } from '../../src/alias/service/alias-link.service.ts';
import { PersonMergeService } from '../../src/person/service/person-merge.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { LineupPublishService } from '../../src/team/service/lineup-publish.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedAliases } from '../@generic/util/seed-aliases.util.ts';

const firstQueriesOf = Effect.fn('test.firstQueriesOf')(function* <Value, Failure, Requirements>(
    effect: Effect.Effect<Value, Failure, Requirements>
) {
    const statements: string[] = [];
    const tracer = Tracer.make({
        span: options => {
            const span = new Tracer.NativeSpan(options);
            const record = span.attribute.bind(span);
            span.attribute = (key, value) => {
                if (key === 'db.query.text') {
                    statements.push(String(value));
                }

                record(key, value);
            };

            return span;
        }
    });
    yield* effect.pipe(Effect.withTracer(tracer));

    return statements.slice(0, 2);
});

const underLockGuard = <Value, Failure, Requirements>(slug: string, table: SQL, effect: Effect.Effect<Value, Failure, Requirements>) =>
    Effect.gen(function* () {
        const db = yield* DbService;
        yield* db.execute(sql`
            create function play.require_lock() returns trigger language plpgsql as $$
            begin
                if not exists (
                    select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
                    and ((classid::bigint << 32) | objid::bigint) = hashtextextended(tg_argv[0], 0)
                ) then
                    raise exception 'no community lock';
                end if;
                return new;
            end $$`);
        yield* db.execute(
            sql`create trigger require_lock before insert on ${table} for each row execute function play.require_lock(${sql.raw(`'rondo.community:${slug}'`)})`
        );

        return yield* Effect.exit(effect).pipe(
            Effect.ensuring(db.execute(sql`drop function play.require_lock cascade`).pipe(Effect.orDie))
        );
    });

layer(CoreTestLayer, { timeout: 60_000 })('alias community lock', it => {
    it.effect('takes the community lock before it reads, in every change of links, people and teams', () =>
        recordTelegram(function* () {
            const lineupPublishService = yield* LineupPublishService;
            const aliasLinkService = yield* AliasLinkService;
            const telegramAccountService = yield* TelegramAccountService;
            const personMergeService = yield* PersonMergeService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const slug = 'lock-order-fc';
            const { communityId, account, aliasId, sessionId } = yield* seedAliases(slug, 240n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const alias = { communityId, aliasId: aliasId('гонзо'), actorPersonId: null };
            const [entry] = yield* db
                .select()
                .from(lineupEntry)
                .where(and(eq(lineupEntry.aliasId, aliasId('олег')), eq(lineupEntry.sessionId, sessionId)));
            const entryTarget = { communityId, entryId: requiredId(entry?.id), actorPersonId: null };
            const other = yield* telegramAccountService.syncMember(
                communityId,
                { id: 249n, firstName: 'Second' },
                MembershipStatusEnum.ACTIVE
            );
            const target = yield* sessionService.require(communityId, sessionId);
            const firstStatements = [
                yield* firstQueriesOf(aliasLinkService.linkAlias({ ...alias, personId: account })),
                yield* firstQueriesOf(aliasLinkService.unlinkAlias(alias)),
                yield* firstQueriesOf(aliasLinkService.linkEntry({ ...entryTarget, personId: account })),
                yield* firstQueriesOf(aliasLinkService.unlinkEntry(entryTarget)),
                yield* firstQueriesOf(
                    personMergeService.merge({ communityId, fromPersonId: other, intoPersonId: account, actorPersonId: null })
                ),
                yield* firstQueriesOf(
                    lineupPublishService
                        .publish({
                            communityId: target.communityId,
                            sessionId: target.id,
                            version: 0,
                            fingerprint: '',
                            locale: LocaleEnum.UK,
                            actorPersonId: null,
                            approval: null,
                            privateChatId: null,
                            fallback: Option.none()
                        })
                        .pipe(Effect.ignore)
                )
            ];

            for (const [timeout, lock] of firstStatements) {
                expect(timeout).toBe("set local lock_timeout = '2s'");
                expect(lock).toContain('pg_advisory_xact_lock');
            }
        })
    );

    it.effect('stores a live line-up only under the community lock', () =>
        recordTelegram(function* () {
            const outcome = yield* underLockGuard(
                'live-lock-fc',
                sql`play.team`,
                seedAliases('live-lock-fc', 210n, '🟢Я, Гонзо\n🔵Олег, Семён')
            );
            const otherKey = yield* underLockGuard(
                'another-fc',
                sql`play.team`,
                seedAliases('live-lock-2-fc', 260n, '🟢Я, Гонзо\n🔵Олег, Семён')
            );

            expect(Exit.isSuccess(outcome)).toBe(true);
            expect(Exit.isFailure(otherKey)).toBe(true);
        })
    );
});

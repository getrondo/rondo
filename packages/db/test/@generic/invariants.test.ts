import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, layer } from '@effect/vitest';
import {
    type CommunityIdType,
    AliasKindEnum,
    AliasLinkMethodEnum,
    AliasLinkStatusEnum,
    AliasResolutionEnum,
    SignupStatusEnum,
    SportEnum
} from '@rondo/contracts';
import { eq, sql } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { ActorKindEnum } from '../../src/audit/enum/actor-kind.enum.ts';
import {
    requireStored,
    DbService,
    type fixture,
    activity,
    aliasLink,
    auditLog,
    community,
    person,
    personAlias,
    priceRule,
    session,
    signup,
    signupEvent,
    team,
    teamColor,
    telegramAccount,
    venue
} from '../../src/index.ts';
import { AccountKindEnum } from '../../src/ledger/enum/account-kind.enum.ts';
import { PriceScopeEnum } from '../../src/ledger/enum/price-scope.enum.ts';
import { TxnKindEnum } from '../../src/ledger/enum/txn-kind.enum.ts';
import { account } from '../../src/ledger/table/account.table.ts';
import { ledgerEntry } from '../../src/ledger/table/ledger-entry.table.ts';
import { ledgerTxn } from '../../src/ledger/table/ledger-txn.table.ts';
import { testDbLayer } from '../../src/testing.ts';
import { BookingStatusEnum } from '../../src/venue/enum/booking-status.enum.ts';
import { booking } from '../../src/venue/table/booking.table.ts';
import { field } from '../../src/venue/table/field.table.ts';

const seedCommunity = Effect.fn('test.seedCommunity')(function* (slug: string) {
    const db = yield* DbService;
    const [row] = yield* db.insert(community).values({ slug, name: slug }).returning({ id: community.id });

    return yield* requireStored(row?.id);
});

const postTxn = Effect.fn('test.postTxn')(function* (
    communityId: CommunityIdType,
    entries: readonly Pick<typeof ledgerEntry.$inferInsert, 'accountId' | 'amountCents'>[]
) {
    const db = yield* DbService;

    return yield* Effect.exit(
        db.transaction(tx =>
            Effect.gen(function* () {
                const occurredAt = yield* DateTime.nowAsDate;
                const [txn] = yield* tx
                    .insert(ledgerTxn)
                    .values({ communityId, occurredAt, kind: TxnKindEnum.PAYMENT })
                    .returning({ id: ledgerTxn.id });
                const txnId = yield* requireStored(txn?.id);
                yield* tx
                    .insert(ledgerEntry)
                    .values(entries.map(entry => ({ txnId, accountId: entry.accountId, amountCents: entry.amountCents })));
            })
        )
    );
});

layer(testDbLayer, { timeout: 60_000 })('database invariants', it => {
    it.effect('fixture inserts reject an opponent id in the squad column and a plain string in both', () =>
        Effect.sync(() => {
            type Fixture = typeof fixture.$inferInsert;
            const swapped: Fixture['opponentId'] extends Fixture['squadId'] ? true : false = false;
            const plain: string extends Fixture['squadId' | 'opponentId'] ? true : false = false;
            expect([swapped, plain]).toEqual([false, false]);
        })
    );

    it.effect('rejects overlapping bookings on the same field', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const communityId = yield* seedCommunity('bookings');
            const [venueRow] = yield* db.insert(venue).values({ communityId, name: 'Arena' }).returning({ id: venue.id });
            const [fieldRow] = yield* db
                .insert(field)
                .values({ venueId: yield* requireStored(venueRow?.id), label: '1' })
                .returning({ id: field.id });
            const fieldId = yield* requireStored(fieldRow?.id);

            yield* db
                .insert(booking)
                .values({ fieldId, during: '[2026-01-05 18:00+00,2026-01-05 19:30+00)', status: BookingStatusEnum.CONFIRMED });
            const overlap = yield* Effect.exit(
                db
                    .insert(booking)
                    .values({ fieldId, during: '[2026-01-05 19:00+00,2026-01-05 20:00+00)', status: BookingStatusEnum.CONFIRMED })
            );
            const released = yield* Effect.exit(
                db
                    .insert(booking)
                    .values({ fieldId, during: '[2026-01-05 19:00+00,2026-01-05 20:00+00)', status: BookingStatusEnum.RELEASED })
            );

            expect(Exit.isFailure(overlap)).toBe(true);
            expect(Exit.isSuccess(released)).toBe(true);
        })
    );

    it.effect('accepts balanced ledger transactions and rejects unbalanced ones', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const communityId = yield* seedCommunity('ledger');
            const [receivable, cash] = yield* db
                .insert(account)
                .values([
                    { communityId, kind: AccountKindEnum.PLAYER_RECEIVABLE, name: 'Player' },
                    { communityId, kind: AccountKindEnum.CASH_BOX, name: 'Cash' }
                ])
                .returning({ id: account.id });
            const receivableId = yield* requireStored(receivable?.id);
            const cashId = yield* requireStored(cash?.id);
            const post = (amounts: readonly number[]) =>
                postTxn(communityId, [
                    { accountId: receivableId, amountCents: amounts[0] ?? 0 },
                    { accountId: cashId, amountCents: amounts[1] ?? 0 }
                ]);

            const balanced = yield* post([-1000, 1000]);
            expect(Exit.isSuccess(balanced)).toBe(true);
            const unbalanced = yield* post([-1000, 900]);
            expect(Exit.isFailure(unbalanced)).toBe(true);
        })
    );

    it.effect('rejects ledger transactions across communities or currencies', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const communityId = yield* seedCommunity('ledger-home');
            const otherId = yield* seedCommunity('ledger-other');
            const [home, sameCurrency, otherCurrency, foreign] = yield* db
                .insert(account)
                .values([
                    { communityId, kind: AccountKindEnum.PLAYER_RECEIVABLE, name: 'Home' },
                    { communityId, kind: AccountKindEnum.CASH_BOX, name: 'Cash' },
                    { communityId, kind: AccountKindEnum.ORGANIZER_BANK, name: 'Dollars', currency: 'USD' },
                    { communityId: otherId, kind: AccountKindEnum.CASH_BOX, name: 'Foreign' }
                ])
                .returning({ id: account.id });
            const homeId = yield* requireStored(home?.id);
            const post = (credit: typeof account.$inferSelect.id) =>
                postTxn(communityId, [
                    { accountId: homeId, amountCents: -500 },
                    { accountId: credit, amountCents: 500 }
                ]);

            const local = yield* requireStored(sameCurrency?.id).pipe(Effect.flatMap(post));
            expect(Exit.isSuccess(local)).toBe(true);
            const crossCommunity = yield* requireStored(foreign?.id).pipe(Effect.flatMap(post));
            expect(Exit.isFailure(crossCommunity)).toBe(true);
            const crossCurrency = yield* requireStored(otherCurrency?.id).pipe(Effect.flatMap(post));
            expect(Exit.isFailure(crossCurrency)).toBe(true);
        })
    );

    it.effect('rejects price rules with an empty headcount range', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const communityId = yield* seedCommunity('prices');
            const insert = (headcount: string | null) =>
                Effect.exit(
                    db
                        .insert(priceRule)
                        .values({ communityId, scope: PriceScopeEnum.COMMUNITY, amountCents: 800, headcount, valid: '[2026-01-01,)' })
                );

            const empty = yield* insert('empty');
            expect(Exit.isFailure(empty)).toBe(true);
            const valid = yield* insert('[8,12]');
            expect(Exit.isSuccess(valid)).toBe(true);
        })
    );

    it.effect('keeps ledger entries append-only', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const update = yield* Effect.exit(db.execute(sql`update finance.ledger_entry set amount_cents = amount_cents * 2`));
            const rows = yield* db.select().from(ledgerEntry);

            expect(rows.length).toBeGreaterThan(0);
            expect(Exit.isFailure(update)).toBe(true);
        })
    );

    it.effect('keeps the newest of several accounts with one username when the unique index is created', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const file = fileURLToPath(new URL('../../drizzle/20261124175907_telegram_identity/migration.sql', import.meta.url));
            const statements = readFileSync(file, 'utf8')
                .split('--> statement-breakpoint')
                .filter(statement => statement.includes('"username"'));
            yield* db.execute(sql`drop index identity.telegram_account_username_uq`);
            yield* db.insert(telegramAccount).values([
                {
                    tgUserId: 1n,
                    firstName: 'Old',
                    username: 'Striker',
                    lastSeenAt: DateTime.toDateUtc(DateTime.makeUnsafe('2025-01-01T00:00:00Z'))
                },
                {
                    tgUserId: 2n,
                    firstName: 'New',
                    username: 'striker',
                    lastSeenAt: DateTime.toDateUtc(DateTime.makeUnsafe('2025-02-01T00:00:00Z'))
                },
                {
                    tgUserId: 3n,
                    firstName: 'Same',
                    username: 'STRIKER',
                    lastSeenAt: DateTime.toDateUtc(DateTime.makeUnsafe('2025-02-01T00:00:00Z'))
                },
                { tgUserId: 4n, firstName: 'Other', username: 'keeper' }
            ]);
            const outcome = yield* Effect.exit(
                Effect.gen(function* () {
                    for (const statement of statements) {
                        yield* db.execute(sql.raw(statement));
                    }
                })
            );
            const rows = yield* db.select().from(telegramAccount).orderBy(telegramAccount.tgUserId);

            expect(Exit.isSuccess(outcome)).toBe(true);
            expect(rows.map(({ username }) => username)).toEqual([null, null, 'STRIKER', 'keeper']);
        })
    );

    it.effect('turns existing links into decisions, also again for links changed meanwhile, and forbids overlapping ones', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const communityId = yield* seedCommunity('decisions');
            const people = yield* db
                .insert(person)
                .values(['Guest', 'Linked', 'Undone'].map(displayName => ({ displayName })))
                .returning({ id: person.id });
            const guest = yield* requireStored(people[0]?.id);
            const linked = yield* requireStored(people[1]?.id);
            const undone = yield* requireStored(people[2]?.id);
            const aliases = yield* db
                .insert(personAlias)
                .values([
                    { communityId, alias: 'A', aliasNorm: 'a', personId: linked, resolution: AliasResolutionEnum.CONFIRMED },
                    {
                        communityId,
                        alias: 'B',
                        aliasNorm: 'b',
                        personId: guest,
                        guestPersonId: guest,
                        resolution: AliasResolutionEnum.GUEST
                    },
                    {
                        communityId,
                        alias: 'C',
                        aliasNorm: 'c',
                        personId: guest,
                        guestPersonId: guest,
                        resolution: AliasResolutionEnum.UNRESOLVED
                    },
                    {
                        communityId,
                        alias: 'Я',
                        aliasNorm: 'я',
                        kind: AliasKindEnum.SELF,
                        personId: linked,
                        resolution: AliasResolutionEnum.CONFIRMED
                    }
                ])
                .returning({ id: personAlias.id });
            const confirmedId = yield* requireStored(aliases[0]?.id);
            const undoneId = yield* requireStored(aliases[1]?.id);
            const undo = (entityId: string, from: string) =>
                db.insert(auditLog).values({
                    communityId,
                    actorKind: ActorKindEnum.USER,
                    action: 'alias.unlink',
                    entityType: 'alias',
                    entityId,
                    diff: { from, to: guest }
                });
            yield* undo(undoneId, undone);
            const backfill = Effect.fn('test.backfill')(function* () {
                yield* db.execute(sql`select identity.backfill_alias_links()`);

                return yield* db
                    .select({
                        aliasId: aliasLink.aliasId,
                        personId: aliasLink.personId,
                        during: sql<string>`${aliasLink.during}::text`,
                        status: aliasLink.status
                    })
                    .from(aliasLink)
                    .where(eq(aliasLink.communityId, communityId))
                    .orderBy(aliasLink.status, aliasLink.personId);
            });
            const links = yield* backfill();
            const again = yield* backfill();
            yield* db
                .update(personAlias)
                .set({ personId: guest, guestPersonId: guest, resolution: AliasResolutionEnum.GUEST })
                .where(eq(personAlias.id, confirmedId));
            yield* undo(confirmedId, linked);
            yield* db
                .update(personAlias)
                .set({ personId: undone, resolution: AliasResolutionEnum.CONFIRMED })
                .where(eq(personAlias.id, undoneId));
            const changed = yield* backfill();
            yield* db.update(personAlias).set({ personId: linked }).where(eq(personAlias.id, undoneId));
            const moved = yield* backfill();

            const overlapping = yield* Effect.exit(
                db.insert(aliasLink).values({
                    communityId,
                    aliasId: confirmedId,
                    personId: linked,
                    during: '[2025-01-01,2025-02-01)',
                    method: AliasLinkMethodEnum.ADMIN,
                    status: AliasLinkStatusEnum.REJECTED
                })
            );

            expect(links).toEqual([
                { aliasId: confirmedId, personId: linked, during: '(,)', status: 'approved' },
                { aliasId: undoneId, personId: undone, during: '(,)', status: 'rejected' }
            ]);
            expect(again).toEqual(links);
            expect(changed).toEqual([
                { aliasId: undoneId, personId: undone, during: '(,)', status: 'approved' },
                { aliasId: confirmedId, personId: linked, during: '(,)', status: 'rejected' }
            ]);
            expect(moved).toEqual([
                { aliasId: undoneId, personId: linked, during: '(,)', status: 'approved' },
                { aliasId: confirmedId, personId: linked, during: '(,)', status: 'rejected' }
            ]);
            expect(Exit.isFailure(overlapping)).toBe(true);
        })
    );

    it.effect('lets a sign-up event go only together with its sign-up, whatever the session settings say', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const communityId = yield* seedCommunity('signup-events');
            const [activityRow] = yield* db
                .insert(activity)
                .values({ communityId, sport: SportEnum.FOOTBALL, name: 'Football' })
                .returning({ id: activity.id });
            const [personRow] = yield* db.insert(person).values({ displayName: 'Player' }).returning({ id: person.id });
            const activityId = yield* requireStored(activityRow?.id);
            const sessionOf = () =>
                db
                    .insert(session)
                    .values({
                        communityId,
                        activityId,
                        localDate: '2026-12-01',
                        startsAt: DateTime.toDateUtc(DateTime.makeUnsafe('2026-12-01T18:00:00Z'))
                    })
                    .returning({ id: session.id });
            const [kept] = yield* sessionOf();
            const [gone] = yield* sessionOf();
            const goneId = yield* requireStored(gone?.id);
            for (const sessionId of [yield* requireStored(kept?.id), goneId]) {
                const [signupRow] = yield* db
                    .insert(signup)
                    .values({ sessionId, personId: yield* requireStored(personRow?.id), status: SignupStatusEnum.IN })
                    .returning({ id: signup.id });
                yield* db.insert(signupEvent).values({ signupId: yield* requireStored(signupRow?.id), toStatus: SignupStatusEnum.IN });
            }
            const direct = yield* Effect.exit(
                db.transaction(() =>
                    db
                        .execute(sql`select set_config('rondo.erase_game', 'on', true)`)
                        .pipe(Effect.andThen(db.execute(sql`delete from scheduling.signup_event`)))
                )
            );
            const cascaded = yield* Effect.exit(db.delete(session).where(eq(session.id, goneId)));
            const left = yield* db.select({ signupId: signupEvent.signupId }).from(signupEvent);

            expect(Exit.isFailure(direct)).toBe(true);
            expect(Exit.isSuccess(cascaded)).toBe(true);
            expect(left).toHaveLength(1);
        })
    );

    it.effect('removes names from old rename events, keeps the events and leaves the log append-only', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const event = { actorKind: ActorKindEnum.USER, entityType: 'person', entityId: 'renamed' };
            yield* db.insert(auditLog).values([
                { ...event, action: 'person.rename', diff: { displayName: 'Old Name' } },
                { ...event, action: 'person.rename', diff: { displayName: 'Old Name', note: 1 } },
                { ...event, action: 'venue.create', diff: { displayName: 'Venue' } }
            ]);
            const file = fileURLToPath(new URL('../../drizzle/20261125145839_audit_rename_names/migration.sql', import.meta.url));
            yield* db.execute(sql.raw(readFileSync(file, 'utf8')));
            const events = yield* db.select().from(auditLog).where(eq(auditLog.entityId, 'renamed')).orderBy(auditLog.id);
            const mutated = yield* Effect.exit(db.update(auditLog).set({ diff: null }));

            expect(events.map(({ action, diff }) => [action, diff])).toEqual([
                ['person.rename', null],
                ['person.rename', { note: 1 }],
                ['venue.create', { displayName: 'Venue' }]
            ]);
            expect(Exit.isFailure(mutated)).toBe(true);
        })
    );

    it.effect('stores the money red bib as red, keeps its squads on the same row and merges it into an existing red', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const settings = {
                ingest: {
                    teamColors: [
                        { emoji: '💷', name: 'orange' },
                        { emoji: '💶', name: 'blue' }
                    ]
                }
            };
            const communities = yield* db
                .insert(community)
                .values([
                    { slug: 'money-red', name: 'Money', settings },
                    { slug: 'money-red-taken', name: 'Taken', settings }
                ])
                .returning({ id: community.id });
            const moneyId = yield* requireStored(communities[0]?.id);
            const withRedId = yield* requireStored(communities[1]?.id);
            const [activityRow] = yield* db
                .insert(activity)
                .values({ communityId: moneyId, sport: SportEnum.FOOTBALL, name: 'Football' })
                .returning({ id: activity.id });
            const [takenActivity] = yield* db
                .insert(activity)
                .values({ communityId: withRedId, sport: SportEnum.FOOTBALL, name: 'Football' })
                .returning({ id: activity.id });
            const [orange, takenOrange, red] = yield* db
                .insert(teamColor)
                .values([
                    { communityId: moneyId, name: 'orange', emoji: '💷' },
                    { communityId: withRedId, name: 'orange', emoji: '💷' },
                    { communityId: withRedId, name: 'red', emoji: '🔴' }
                ])
                .returning({ id: teamColor.id });
            const [takenGame] = yield* db
                .insert(session)
                .values({
                    communityId: withRedId,
                    activityId: yield* requireStored(takenActivity?.id),
                    localDate: '2026-01-03',
                    startsAt: DateTime.toDateUtc(DateTime.makeUnsafe('2026-01-03T18:00:00Z'))
                })
                .returning({ id: session.id });
            const takenGameId = yield* requireStored(takenGame?.id);
            yield* db.insert(team).values({ sessionId: takenGameId, ordinal: 1, colorId: takenOrange?.id });
            const [game] = yield* db
                .insert(session)
                .values({
                    communityId: moneyId,
                    activityId: yield* requireStored(activityRow?.id),
                    localDate: '2026-01-02',
                    startsAt: DateTime.toDateUtc(DateTime.makeUnsafe('2026-01-02T18:00:00Z'))
                })
                .returning({ id: session.id });
            const gameId = yield* requireStored(game?.id);
            yield* db.insert(team).values({ sessionId: gameId, ordinal: 1, colorId: orange?.id });
            const badges = readFileSync(
                fileURLToPath(new URL('../../drizzle/20261125115337_team_badges/migration.sql', import.meta.url)),
                'utf8'
            )
                .split('--> statement-breakpoint')
                .map(statement => statement.trim());

            for (const statement of [...badges, ...badges]) {
                yield* db.execute(sql.raw(statement));
            }

            const colours = yield* db
                .select({ communityId: teamColor.communityId, name: teamColor.name, emoji: teamColor.emoji })
                .from(teamColor)
                .orderBy(teamColor.name);
            const [squad] = yield* db.select({ colorId: team.colorId }).from(team).where(eq(team.sessionId, gameId));
            const [stored] = yield* db.select({ settings: community.settings }).from(community).where(eq(community.id, moneyId));

            expect(colours.filter(colour => colour.communityId === moneyId)).toEqual([{ communityId: moneyId, name: 'red', emoji: '💷' }]);
            const [takenSquad] = yield* db.select({ colorId: team.colorId }).from(team).where(eq(team.sessionId, takenGameId));

            expect(colours.filter(colour => colour.communityId === withRedId).map(({ name }) => name)).toEqual(['red']);
            expect(squad?.colorId).toBe(orange?.id);
            expect(takenSquad?.colorId).toBe(red?.id);
            expect(stored?.settings).toEqual({
                ingest: {
                    teamColors: [
                        { emoji: '💷', name: 'red' },
                        { emoji: '💶', name: 'blue' }
                    ]
                }
            });
        })
    );
});

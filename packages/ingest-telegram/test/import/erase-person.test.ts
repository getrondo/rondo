import { layer, expect } from '@effect/vitest';
import {
    type CommunityIdType,
    type PersonIdType,
    BadgeColourEnum,
    MembershipStatusEnum,
    SignupStatusEnum,
    VoteChoiceEnum
} from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import {
    type TelegramMessageType,
    AliasLinkService,
    TelegramAccountService,
    IngestService,
    ErasureService,
    PersonService,
    TeamPreferenceService,
    PersonMergeService,
    SignupService
} from '@rondo/core';
import { seedConfig, seedCommunity, seedGame } from '@rondo/core/testing';
import {
    DbService,
    attendance,
    session,
    lineupEntry,
    pollVote,
    community,
    personAlias,
    lineupDelivery,
    person,
    pendingAction,
    adminState,
    auditLog,
    telegramAuthor,
    telegramAccount,
    homeColour,
    signup,
    LineupDeliveryStatusEnum
} from '@rondo/db';
import { sql, eq, and, ne, isNotNull, inArray } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { ApprovalService } from '../../src/approval/service/approval.service.ts';
import { ImportService } from '../../src/import/service/import.service.ts';
import { ImportTestLayer } from '../@generic/layer/import-test.layer.ts';

const goneId = 7_700_001;

const otherId = 7_700_002;

const days = Array.from({ length: 12 }, (_, index) => `2025-05-${String(index + 1).padStart(2, '0')}`);

const secrets = ['Зорро', 'zorro', 'Секрет', 'Дон Диего'];

const messagesOf = (author: { readonly author: string; readonly authorId?: number }) =>
    days.flatMap((day, index): TelegramMessageType[] => {
        const base = { kind: 'message' as const, media: [], author: 'Org' };

        return [
            {
                ...base,
                id: index * 10 + 1,
                sentAt: DateTime.toDate(DateTime.makeUnsafe(`${day}T08:00:00Z`)),
                poll: { question: 'Сегодня футбол 19.00 North', answers: ['+', '-'] }
            },
            {
                ...base,
                id: index * 10 + 2,
                sentAt: DateTime.toDate(DateTime.makeUnsafe(`${day}T12:00:00Z`)),
                text: `Составы на сегодня, North:\n🟢${index === 11 ? '@zorro_tg' : 'Зорро'}, Олег${index}, Шурик${index === 0 ? ', Зорро +1' : ''}\n🔵Семён${index}${index === 1 ? ', Друг Зорро' : ''}`
            },
            { ...base, id: index * 10 + 3, sentAt: DateTime.toDate(DateTime.makeUnsafe(`${day}T13:00:00Z`)), ...author, text: 'ок' }
        ];
    });

const knownAuthor = { author: 'Секрет Дон Диего', authorId: goneId };

const importAll = Effect.fn('test.importAll')(function* (slug: string, author: Parameters<typeof messagesOf>[0] = knownAuthor) {
    const importService = yield* ImportService;

    return yield* importService.importMessages({
        config: seedConfig(slug),
        messages: messagesOf(author),
        fileSha256: 'sha',
        allowRemoval: true,
        snapshot: Option.some({
            users: new Map(
                [
                    { id: goneId, first: 'Секрет', last: 'Дон Диего', username: 'zorro_tg' },
                    { id: otherId, first: 'Other', last: null, username: null }
                ].map(user => [user.id, { ...user, bot: false, deleted: false, member: true }])
            ),
            pollIdByMessage: new Map(days.map((_, index) => [index * 10 + 1, `${slug}-${index}`])),
            votes: days.map((_, index) => ({
                pollId: `${slug}-${index}`,
                userId: goneId,
                choice: VoteChoiceEnum.YES,
                votedAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-01T09:00:00Z'))
            }))
        })
    });
});

// Every text of every table, so a place nobody thought of fails the test
const leaks = Effect.gen(function* () {
    const db = yield* DbService;
    const { rows: tables } = yield* db.execute<{ readonly name: string }>(sql`
        select format('%I.%I', table_schema, table_name) as name from information_schema.tables
        where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
    `);
    const found: string[] = [];

    for (const { name } of tables) {
        for (const secret of secrets) {
            const { rows } = yield* db.execute(
                sql`select 1 from ${sql.raw(name)} stored where stored::text ilike ${`%${secret}%`} limit 1`
            );
            found.push(...rows.map(() => `${name} ${secret}`));
        }
    }

    return found;
});

const countsOf = Effect.fn('test.countsOf')(function* (communityId: CommunityIdType, personId: PersonIdType) {
    const db = yield* DbService;
    const ofPerson = yield* db
        .select({ sessionId: attendance.sessionId })
        .from(attendance)
        .innerJoin(session, eq(session.id, attendance.sessionId))
        .where(and(eq(session.communityId, communityId), eq(attendance.personId, personId)));
    const all = yield* db
        .select({ guest: lineupEntry.isGuest, host: lineupEntry.guestOfPersonId })
        .from(lineupEntry)
        .innerJoin(session, eq(session.id, lineupEntry.sessionId))
        .where(eq(session.communityId, communityId));

    return {
        games: yield* db.$count(session, eq(session.communityId, communityId)),
        attended: ofPerson.length,
        votes: yield* db.$count(pollVote, eq(pollVote.tgUserId, BigInt(goneId))),
        entries: all.length,
        guests: all.filter(({ guest, host }) => guest && host === personId).length
    };
});

const rawsOf = (communityId: CommunityIdType) =>
    Effect.gen(function* () {
        const db = yield* DbService;
        return yield* db
            .select({ date: session.localDate, raw: lineupEntry.raw })
            .from(lineupEntry)
            .innerJoin(session, eq(session.id, lineupEntry.sessionId))
            .where(and(eq(session.communityId, communityId), ne(session.localDate, '2025-05-12')))
            .orderBy(session.localDate, lineupEntry.teamOrdinal, lineupEntry.position);
    });

const prepare = Effect.fn('test.prepare')(function* (slug: string) {
    const aliasLinkService = yield* AliasLinkService;
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    yield* importAll(slug);
    const [home] = yield* db.select({ id: community.id }).from(community).where(eq(community.slug, slug));
    const communityId = requiredId(home?.id);
    const personId = yield* telegramAccountService.personIdOf(BigInt(goneId)).pipe(Effect.map(requiredId));
    const [alias] = yield* db
        .select()
        .from(personAlias)
        .where(and(eq(personAlias.communityId, communityId), eq(personAlias.aliasNorm, 'зорро')));
    yield* aliasLinkService.linkAlias({ communityId, aliasId: requiredId(alias?.id), personId, actorPersonId: null });
    yield* importAll(slug);
    const [shared] = yield* db
        .select({ id: lineupEntry.id })
        .from(lineupEntry)
        .innerJoin(session, eq(session.id, lineupEntry.sessionId))
        .where(and(eq(session.communityId, communityId), eq(lineupEntry.raw, '@zorro_tg')));

    const [game] = yield* db.select({ id: session.id }).from(session).where(eq(session.communityId, communityId));
    yield* db
        .insert(lineupDelivery)
        .values({ sessionId: requiredId(game?.id), chatId: -1n, text: '<a>Ян</a>, <a>D&amp;G</a>', status: LineupDeliveryStatusEnum.SENT });
    yield* db.insert(person).values({ displayName: 'Дон Диего', mergedIntoPersonId: personId });
    const expiresAt = DateTime.toDate(DateTime.makeUnsafe('2030-01-01T00:00:00Z'));
    const action = { communityId, requestedByTgUserId: 5n, kind: 'rename_person', expiresAt };
    yield* db.insert(pendingAction).values([
        { ...action, payload: { name: 'Зорро' }, summary: 'rename Зорро' },
        { ...action, payload: { name: 'keep' }, summary: 'rename Other' }
    ]);
    yield* db.insert(adminState).values([
        { tgUserId: 5n, communityId, draft: { note: 'zorro_tg' }, awaiting: 'venue_name', mutedOffers: [communityId], expiresAt },
        { tgUserId: BigInt(goneId), communityId, mutedOffers: [communityId], expiresAt }
    ]);

    return { communityId, personId, shared };
});

layer(ImportTestLayer, { timeout: 60_000 })('erasing a person', it => {
    it.effect('scrubs every stored name, keeps the counts, and neither an import nor the group brings them back', () =>
        Effect.gen(function* () {
            const approvalService = yield* ApprovalService;
            const ingestService = yield* IngestService;
            const erasureService = yield* ErasureService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const slug = 'erase-fc';
            const { communityId, personId, shared } = yield* prepare(slug);
            expect(shared).toBeDefined();
            const before = yield* countsOf(communityId, personId);
            expect(before).toMatchObject({ games: 12, attended: 12, votes: 12, guests: 2 });

            const leaked = yield* leaks;
            const preview = yield* erasureService.preview({ communityId, personId });
            const afterPreview = yield* leaks;
            expect(afterPreview).toEqual(leaked);
            const erased = yield* erasureService.erase({ communityId, personId });

            expect(preview).toEqual(erased);
            expect(erased).toEqual({
                people: 2,
                accounts: 1,
                nicknames: 2,
                authors: 1,
                pendingActions: 1,
                adminStates: 2,
                assistantMessages: 0
            });
            const dialogs = yield* db.select().from(adminState).where(eq(adminState.communityId, communityId));
            expect(dialogs).toMatchObject([{ tgUserId: 5n, mutedOffers: [communityId], awaiting: null, draft: {}, revision: 1 }]);
            expect(dialogs[0]?.expiresAt.getTime()).toBeLessThanOrEqual((yield* DateTime.nowAsDate).getTime());
            const afterErasure = yield* leaks;
            expect(afterErasure).toEqual([]);
            // A short or escaped name is in no search text: every posted text of the community goes
            const deliveryTexts = yield* db.$count(lineupDelivery, isNotNull(lineupDelivery.text));
            expect(deliveryTexts).toBe(0);
            const storedCounts = yield* countsOf(communityId, personId);
            expect(storedCounts).toEqual(before);
            const actions = yield* db
                .select({ summary: pendingAction.summary, status: pendingAction.status })
                .from(pendingAction)
                .orderBy(pendingAction.summary);
            expect(actions).toEqual([
                { summary: '', status: 'rejected' },
                { summary: 'rename Other', status: 'proposed' }
            ]);
            const [audited] = yield* db.select().from(auditLog).where(eq(auditLog.action, 'person.erase'));
            expect(audited).toMatchObject({ entityId: personId, diff: erased });

            const raws = yield* rawsOf(communityId);
            yield* importAll(slug, { author: 'Секрет Дон Диего' });
            const reimportedNames = yield* rawsOf(communityId);
            expect(reimportedNames).toEqual(raws);
            yield* db.insert(telegramAuthor).values({
                communityId,
                displayName: 'Секрет',
                firstSeenAt: DateTime.toDate(DateTime.makeUnsafe(0)),
                lastSeenAt: DateTime.toDate(DateTime.makeUnsafe(0))
            });
            yield* importAll(slug, { author: 'Секрет', authorId: goneId });
            yield* approvalService.loadApprovals({
                slug,
                rows: [{ nickname: 'Зорро', aliasNorm: 'зорро', tgUserId: BigInt(goneId), messageId: 2, date: '2025-05-01' }],
                decidedAt: DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z'))
            });
            yield* importAll(slug);
            const afterReimport = yield* leaks;
            expect(afterReimport).toEqual([]);
            const reimportedCounts = yield* countsOf(communityId, personId);
            expect(reimportedCounts).toEqual(before);

            const sender = { id: BigInt(goneId), firstName: 'Секрет', lastName: 'Дон Диего', username: 'zorro_tg' };
            const returningPersonId = yield* telegramAccountService.upsert(sender);
            expect(returningPersonId).toBe(personId);
            const post = {
                chatId: -100n,
                sentAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-20T12:00:00Z')),
                senderPersonId: personId,
                senderTgUserId: sender.id,
                senderName: 'Секрет Дон Диего',
                isTrusted: true
            };
            yield* ingestService.groupMessage(communityId, seedConfig(slug), {
                isMain: true,
                ...post,
                messageId: 900,
                text: 'Составы на сегодня, North:\n🟢Зорро, Олег\n🔵Семён, Павел'
            });
            const afterLiveMessage = yield* leaks;
            expect(afterLiveMessage).toEqual([]);
            const liveCounts = yield* countsOf(communityId, personId);
            expect(liveCounts).toMatchObject({ games: 13, attended: 13 });
        })
    );

    it.effect('keeps a nickname of another player and that player, and scrubs only the entries of the erased one', () =>
        Effect.gen(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const telegramAccountService = yield* TelegramAccountService;
            const erasureService = yield* ErasureService;
            const personService = yield* PersonService;
            const db = yield* DbService;
            const slug = 'erase-shared-fc';
            yield* importAll(slug);
            const [home] = yield* db.select({ id: community.id }).from(community).where(eq(community.slug, slug));
            const communityId = requiredId(home?.id);
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 991n, firstName: 'Gone' },
                MembershipStatusEnum.ACTIVE
            );
            const otherPersonId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 992n, firstName: 'Stays' },
                MembershipStatusEnum.ACTIVE
            );
            const [alias] = yield* db
                .select()
                .from(personAlias)
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.aliasNorm, 'шурик')));
            const [first] = yield* db
                .select({ id: lineupEntry.id })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(and(eq(lineupEntry.aliasId, requiredId(alias?.id)), eq(session.localDate, '2025-05-01')));
            yield* aliasLinkService.linkAlias({
                communityId,
                aliasId: requiredId(alias?.id),
                personId: otherPersonId,
                actorPersonId: null
            });
            yield* aliasLinkService.linkEntry({ communityId, entryId: requiredId(first?.id), personId, actorPersonId: null });
            const entries = db
                .select({ date: session.localDate, raw: lineupEntry.raw, personId: lineupEntry.personId })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(eq(lineupEntry.aliasId, requiredId(alias?.id)))
                .orderBy(session.localDate);

            const absentId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 994n, firstName: 'Absent' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(personAlias).values({ communityId, personId: absentId, alias: 'Unused', aliasNorm: 'unused' });
            yield* erasureService.erase({ communityId, personId: absentId });
            yield* erasureService.erase({ communityId, personId });
            const after = yield* entries;
            yield* importAll(slug);

            const formerAliases = yield* db.$count(
                personAlias,
                and(eq(personAlias.communityId, communityId), eq(personAlias.alias, 'Former player'))
            );
            expect(formerAliases).toBe(1);
            expect(after).toHaveLength(days.length);
            expect(after[0]).toEqual({ date: '2025-05-01', raw: null, personId });
            expect(after.slice(1).every(entry => entry.raw === 'Шурик' && entry.personId === otherPersonId)).toBe(true);
            const reimportedEntries = yield* entries;
            expect(reimportedEntries).toEqual(after);
            yield* personService.refreshNames([personId]);
            const [renamed] = yield* db.select().from(person).where(eq(person.id, personId));
            expect(renamed?.displayName).toBe('Former player');
            const [kept] = yield* db.select().from(person).where(eq(person.id, otherPersonId));
            const [account] = yield* db.select().from(telegramAccount).where(eq(telegramAccount.tgUserId, 991n));
            expect(kept?.displayName).toBe('Шурик');
            expect(account).toMatchObject({ personId, firstName: 'Former player', username: null });
        })
    );

    it.effect('refuses to rename or merge an erased person and leaves other people alone', () =>
        Effect.gen(function* () {
            const teamPreferenceService = yield* TeamPreferenceService;
            const telegramAccountService = yield* TelegramAccountService;
            const erasureService = yield* ErasureService;
            const personService = yield* PersonService;
            const personMergeService = yield* PersonMergeService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('erase-rename-fc'));
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 981n, firstName: 'Erased' },
                MembershipStatusEnum.ACTIVE
            );
            const neighbourId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 982n, firstName: 'Kept' },
                MembershipStatusEnum.ACTIVE
            );
            yield* teamPreferenceService.setHomeColour({ communityId, personId, colour: BadgeColourEnum.RED, actorPersonId: null });
            yield* teamPreferenceService.setHomeColour({
                communityId,
                personId: neighbourId,
                colour: BadgeColourEnum.GREEN,
                actorPersonId: null
            });
            yield* erasureService.erase({ communityId, personId });
            yield* teamPreferenceService.setHomeColour({ communityId, personId, colour: BadgeColourEnum.BLUE, actorPersonId: null });
            const colours = yield* db
                .select({ personId: homeColour.personId })
                .from(homeColour)
                .where(inArray(homeColour.personId, [personId, neighbourId]));
            const rename = (id: PersonIdType) =>
                personService.rename({ communityId, personId: id, displayName: 'Again', actorPersonId: null });
            const refused = { failure: { code: 'person_not_found' } };

            expect(colours).toEqual([{ personId: neighbourId }]);
            const renameError = yield* Effect.flip(rename(personId));
            expect(renameError).toMatchObject(refused);
            for (const [fromPersonId, intoPersonId] of [
                [personId, neighbourId],
                [neighbourId, personId]
            ] as const) {
                const mergeError = yield* Effect.flip(
                    personMergeService.merge({ communityId, fromPersonId, intoPersonId, actorPersonId: null })
                );
                expect(mergeError).toMatchObject(refused);
            }
            yield* rename(neighbourId);

            const people = yield* db
                .select({ id: person.id, displayName: person.displayName })
                .from(person)
                .where(inArray(person.id, [personId, neighbourId]));
            expect(new Map(people.map(row => [row.id, row.displayName]))).toEqual(
                new Map([
                    [personId, 'Former player'],
                    [neighbourId, 'Again']
                ])
            );
            const renameCount = yield* db.$count(auditLog, and(eq(auditLog.action, 'person.rename'), eq(auditLog.entityId, personId)));
            expect(renameCount).toBe(0);
        })
    );

    it.effect('unites the author rows of two erased people with one name', () =>
        Effect.gen(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const erasureService = yield* ErasureService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('erase-authors-fc'));

            for (const [id, seen] of [
                [971n, '2025-01-02'],
                [972n, '2025-01-01']
            ] as const) {
                const personId = yield* telegramAccountService.syncMember(
                    communityId,
                    { id, firstName: 'Same Author' },
                    MembershipStatusEnum.ACTIVE
                );
                yield* db.insert(telegramAuthor).values({
                    communityId,
                    displayName: 'Same Author',
                    tgUserId: id,
                    personId,
                    messageCount: 2,
                    firstSeenAt: DateTime.toDate(DateTime.makeUnsafe(seen)),
                    lastSeenAt: DateTime.toDate(DateTime.makeUnsafe(seen))
                });
                yield* erasureService.erase({ communityId, personId });
            }

            const authors = yield* db.select().from(telegramAuthor).where(eq(telegramAuthor.communityId, communityId));
            expect(authors).toHaveLength(1);
            expect(authors[0]).toMatchObject({
                tgUserId: null,
                personId: null,
                messageCount: 4,
                firstSeenAt: DateTime.toDate(DateTime.makeUnsafe('2025-01-01')),
                lastSeenAt: DateTime.toDate(DateTime.makeUnsafe('2025-01-02'))
            });
            expect(authors[0]?.displayName).toMatch(/^erased /u);
        })
    );

    it.effect('scrubs the guests that carry the name of their host, and keeps typed names and other guests', () =>
        Effect.gen(function* () {
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;
            const personService = yield* PersonService;
            const erasureService = yield* ErasureService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('erase-guests-fc');
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 961n, firstName: 'Hostess' },
                MembershipStatusEnum.ACTIVE
            );
            const neighbourId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 962n, firstName: 'Neighbour' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values([personId, neighbourId].map(id => ({ sessionId, personId: id, status: SignupStatusEnum.IN })));
            const change = { communityId, sessionId, actorPersonId: null };
            yield* signupService.addGuests(change, { hostPersonId: personId, count: 1, name: null });
            yield* personService.rename({ communityId, personId, displayName: 'Interim', actorPersonId: null });
            yield* signupService.addGuests(change, { hostPersonId: personId, count: 1, name: null });
            yield* personService.rename({ communityId, personId, displayName: 'Renamed', actorPersonId: null });
            yield* signupService.addGuests(change, { hostPersonId: personId, count: 1, name: 'Typed' });
            yield* signupService.addGuests(change, { hostPersonId: neighbourId, count: 1, name: null });
            yield* db.insert(pendingAction).values({
                communityId,
                requestedByTgUserId: 5n,
                kind: 'x',
                payload: {},
                summary: 'remove Interim +2',
                expiresAt: DateTime.toDate(DateTime.makeUnsafe('2030-01-01T00:00:00Z'))
            });

            yield* erasureService.erase({ communityId, personId });

            const guests = yield* db
                .select({ name: person.displayName })
                .from(signup)
                .innerJoin(person, eq(person.id, signup.personId))
                .where(and(eq(signup.sessionId, sessionId), eq(signup.isGuest, true)));
            const actions = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            expect(guests.map(({ name }) => name).toSorted()).toEqual(['Former player +1', 'Former player +2', 'Neighbour +1', 'Typed']);
            expect(actions.map(({ summary }) => summary)).toEqual(['']);
        })
    );

    it.effect('refuses a person of another community', () =>
        Effect.gen(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const erasureService = yield* ErasureService;

            const { communityId } = yield* seedCommunity(seedConfig('erase-other-fc'));
            const personId = yield* telegramAccountService.upsert({ id: 993n, firstName: 'Nobody' });
            const failure = yield* Effect.flip(erasureService.erase({ communityId, personId }));

            expect(failure).toMatchObject({ _tag: 'ActionFailedError' });
        })
    );
});

import { layer, expect } from '@effect/vitest';
import { AliasLinkMethodEnum, AliasLinkStatusEnum, MembershipStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import {
    DbService,
    lineupEntry,
    teamMember,
    telegramChat,
    messageRef,
    team,
    attendance,
    aliasLink,
    session,
    telegramAccount,
    membership,
    community,
    AssignedByEnum,
    ChatKindEnum,
    MessagePurposeEnum
} from '@rondo/db';
import { eq, and } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { ApprovalService } from '../../src/approval/service/approval.service.ts';
import { parseApprovals } from '../../src/approval/util/parse-approvals.util.ts';
import { snapshotFixture } from '../@generic/constant/snapshot-fixture.constant.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';
import { ImportTestLayer } from '../@generic/layer/import-test.layer.ts';
import { accountPerson } from '../@generic/util/account-person.util.ts';

const { linkColumns, games, ids, dayOf, pollMessage, messages, load } = snapshotFixture;
const line = (raw: string, id: number, index: number) => `${raw}|${id}|${pollMessage(index) + 1}|2025-05-${dayOf(index)}`;

layer(ImportTestLayer, { timeout: 60_000 })('loading a snapshot', it => {
    it.effect('leaves teams the bot published alone', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'published-fc';
            const first = yield* load(slug);
            const published = first.entries.find(({ localDate }) => localDate === '2025-05-03')?.entry;
            const sessionId = requiredId(published?.sessionId);
            yield* db.delete(lineupEntry).where(eq(lineupEntry.sessionId, sessionId));
            yield* db.update(teamMember).set({ assignedBy: AssignedByEnum.BALANCER }).where(eq(teamMember.sessionId, sessionId));
            const before = yield* db.select().from(teamMember).where(eq(teamMember.sessionId, sessionId));
            yield* db
                .insert(telegramChat)
                .values({ chatId: -902n, communityId: first.communityId, kind: ChatKindEnum.SUPERGROUP, title: 'Pub' });
            yield* db.insert(messageRef).values({
                chatId: -902n,
                messageId: published?.messageId ?? 0,
                purpose: MessagePurposeEnum.LINEUP,
                entityType: 'session',
                entityId: sessionId
            });
            const again = yield* load(slug);
            const after = yield* db.select().from(teamMember).where(eq(teamMember.sessionId, sessionId));

            expect(before.length).toBeGreaterThan(0);
            expect(after).toEqual(before);
            expect(again.entries.filter(({ entry }) => entry.sessionId === sessionId)).toEqual([]);
        })
    );

    it.effect('keeps published teams of a game that also has entries with vote links', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'balanced-fc';
            const first = yield* load(slug);
            const linked = first.entries.find(
                ({ entry, localDate }) => Object.is(entry.resolvedBy, 'vote') && localDate === '2025-05-05'
            )?.entry;
            const sessionId = requiredId(linked?.sessionId);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            yield* db.delete(team).where(eq(team.sessionId, sessionId));
            const teams = yield* db
                .insert(team)
                .values([1, 2, 3].map(ordinal => ({ sessionId, ordinal })))
                .returning({ id: team.id });
            yield* db.insert(teamMember).values(
                [other, striker].map((personId, index) => ({
                    teamId: requiredId(teams[index]?.id),
                    sessionId,
                    personId,
                    assignedBy: AssignedByEnum.BALANCER
                }))
            );
            const membersOf = () => db.select().from(teamMember).where(eq(teamMember.sessionId, sessionId)).orderBy(teamMember.personId);
            const before = yield* membersOf();
            yield* load(slug);
            const unreferenced = yield* membersOf();
            yield* db
                .insert(telegramChat)
                .values({ chatId: -903n, communityId: first.communityId, kind: ChatKindEnum.SUPERGROUP, title: 'Bal' });
            yield* db.insert(messageRef).values({
                chatId: -903n,
                messageId: 777_777,
                purpose: MessagePurposeEnum.LINEUP,
                entityType: 'session',
                entityId: sessionId
            });
            yield* load(slug);
            const played = yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId));

            expect(linked?.personId).toBe(striker);
            expect(unreferenced).toEqual(before);
            const afterReimport = yield* membersOf();
            expect(afterReimport).toEqual(before);
            expect(played.map(({ personId }) => personId)).toContain(striker);
            expect(played.map(({ personId }) => personId)).not.toContain(other);
        })
    );

    it.effect('pins approved links and lets a rejection block new ones, without storing automatic ones', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'approve-fc';
            const first = yield* load(slug);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            const alias = first.alias('гонзо');
            const linksOf = () =>
                db
                    .select(linkColumns)
                    .from(aliasLink)
                    .where(eq(aliasLink.aliasId, requiredId(alias?.id)));
            const auto = yield* linksOf();
            yield* db.insert(aliasLink).values([
                {
                    communityId: first.communityId,
                    aliasId: requiredId(alias?.id),
                    personId: other,
                    during: '[2025-05-01,2025-05-03)',
                    method: AliasLinkMethodEnum.OWNER_LIST,
                    status: AliasLinkStatusEnum.APPROVED
                }
            ]);
            const pinned = yield* load(slug);
            const gonzo = ({ entries }: typeof first) =>
                entries
                    .filter(({ entry }) => entry.aliasId === alias?.id && !entry.isGuest)
                    .map(({ entry, localDate }) => [localDate, entry.personId]);
            const kept = yield* linksOf();
            yield* db.delete(aliasLink).where(eq(aliasLink.aliasId, requiredId(alias?.id)));
            yield* db.insert(aliasLink).values({
                communityId: first.communityId,
                aliasId: requiredId(alias?.id),
                personId: striker,
                during: '(,)',
                method: AliasLinkMethodEnum.ADMIN,
                status: AliasLinkStatusEnum.REJECTED
            });
            const blocked = yield* load(slug);

            expect(first.alias('гонзо')).toMatchObject({ personId: striker, resolution: 'vote' });
            expect(auto).toEqual([]);
            expect(gonzo(pinned).slice(0, 3)).toEqual([
                ['2025-05-01', other],
                ['2025-05-02', other],
                ['2025-05-03', striker]
            ]);
            expect(kept).toHaveLength(1);
            expect(pinned.alias('гонзо')).toMatchObject({ resolution: 'unresolved' });
            expect(gonzo(blocked).some(([, personId]) => personId === striker)).toBe(false);
            expect(blocked.stats.aliasLinks).toBe(0);
        })
    );

    it.effect('loads a private list of approvals once and compares it after an import', () =>
        Effect.gen(function* () {
            const approvalService = yield* ApprovalService;
            const db = yield* DbService;
            const slug = 'list-fc';
            const first = yield* load(slug);
            const other = yield* accountPerson(ids.other);

            const list = [
                line('Гонзо', ids.striker, 0),
                line('Гонзо', ids.striker, 1),
                line('Олег', ids.other, 4),
                line('Зорро', ids.other, 1)
            ];
            const rows = yield* parseApprovals([...list, line('Никого', ids.other, 1)].join('\n'), testConfig);
            const decidedAt = DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z'));
            const loaded = yield* approvalService.loadApprovals({ slug, rows, decidedAt });
            const again = yield* approvalService.loadApprovals({ slug, rows, decidedAt });
            yield* load(slug);
            const compared = yield* approvalService.compareApprovals(slug, rows);
            const links = yield* db
                .select(linkColumns)
                .from(aliasLink)
                .where(and(eq(aliasLink.communityId, first.communityId), eq(aliasLink.status, AliasLinkStatusEnum.APPROVED)));
            const shared = yield* db
                .select()
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(and(eq(session.communityId, first.communityId), eq(lineupEntry.raw, 'Зорро'), eq(lineupEntry.personId, other)));

            expect(loaded).toMatchObject({ rows: 5, stored: 5 });
            expect(again.stored).toBe(0);
            expect(links).toHaveLength(5);
            expect(links).toMatchObject(links.map(() => ({ decidedAt, method: 'owner_list' })));
            const pinned = yield* db
                .select({ resolvedBy: lineupEntry.resolvedBy })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(
                    and(
                        eq(session.communityId, first.communityId),
                        eq(session.localDate, '2025-05-01'),
                        eq(lineupEntry.raw, 'Гонзо'),
                        eq(lineupEntry.isGuest, false)
                    )
                );
            yield* db
                .update(lineupEntry)
                .set({ personId: null })
                .where(and(eq(lineupEntry.raw, 'Олег'), eq(lineupEntry.personId, other)));
            const broken = yield* approvalService.compareApprovals(slug, rows);

            expect(pinned).toEqual([{ resolvedBy: 'alias' }]);
            expect(broken).toMatchObject({ kept: 3, nicknameGone: 1, linkedToOther: 1 });
            expect(compared).toMatchObject({ rows: 5, kept: 4, nicknameGone: 1, linkedToOther: 0, otherMessage: 0 });
            expect(shared).toHaveLength(1);
            expect(shared[0]?.lineup_entry.isTeamUndecided).toBe(true);
        })
    );

    it.effect('gives no team to a player whose team is undecided, but keeps the attendance', () =>
        Effect.gen(function* () {
            const approvalService = yield* ApprovalService;
            const db = yield* DbService;
            const slug = 'undecided-fc';
            const first = yield* load(slug);
            const other = yield* accountPerson(ids.other);
            const rows = yield* parseApprovals(`Зорро|${ids.other}|12|2025-05-02`, testConfig);
            yield* approvalService.loadApprovals({ slug, rows, decidedAt: DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z')) });
            const game = first.entries.find(({ localDate }) => localDate === '2025-05-02');
            const ofGame = { sessionId: requiredId(game?.entry.sessionId) };
            const teams = yield* db.select().from(teamMember).where(eq(teamMember.sessionId, ofGame.sessionId));
            const played = yield* db.select().from(attendance).where(eq(attendance.sessionId, ofGame.sessionId));

            expect(teams.map(({ personId }) => personId)).not.toContain(other);
            expect(played.map(({ personId }) => personId)).toContain(other);
        })
    );

    it.effect('fills only what is missing from a snapshot and skips a handle that another account holds', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'fill-fc';
            const { communityId } = yield* load(slug);
            const accountOf = (id: number) =>
                db
                    .select()
                    .from(telegramAccount)
                    .where(eq(telegramAccount.tgUserId, BigInt(id)));
            const striker = yield* accountPerson(ids.striker);
            yield* db
                .update(telegramAccount)
                .set({ firstName: 'Live', username: 'live_name' })
                .where(eq(telegramAccount.tgUserId, BigInt(ids.striker)));
            yield* db.insert(telegramAccount).values({ tgUserId: 990_001n, firstName: 'Holder', username: 'STRIKER' });
            yield* db
                .update(telegramAccount)
                .set({ username: null })
                .where(eq(telegramAccount.tgUserId, BigInt(ids.striker)));
            yield* db
                .update(membership)
                .set({ status: MembershipStatusEnum.LEFT })
                .where(and(eq(membership.communityId, communityId), eq(membership.personId, striker)));
            yield* load(slug);
            const [kept] = yield* accountOf(ids.striker);
            const [holder] = yield* accountOf(990_001);
            const [member] = yield* db
                .select()
                .from(membership)
                .where(and(eq(membership.communityId, communityId), eq(membership.personId, striker)));
            yield* db.delete(telegramAccount).where(eq(telegramAccount.tgUserId, 990_001n));
            yield* db
                .update(telegramAccount)
                .set({ firstName: `U${ids.striker}`, username: 'Striker' })
                .where(eq(telegramAccount.tgUserId, BigInt(ids.striker)));

            expect(kept).toMatchObject({ firstName: 'Live', username: null });
            expect(holder?.username).toBe('STRIKER');
            expect(member?.status).toBe('left');
        })
    );

    it.effect('refuses to remove many imported games without a flag and never removes a game with published teams', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'removal-fc';
            const first = yield* load(slug);
            const few = messages.slice(0, 4);
            const refused = yield* Effect.flip(load(slug, few, false));
            const kept = requiredId(first.entries.find(({ localDate }) => localDate === '2025-05-07')?.entry.sessionId);
            yield* db.update(teamMember).set({ assignedBy: AssignedByEnum.BALANCER }).where(eq(teamMember.sessionId, kept));
            yield* load(slug, few, true);
            const left = yield* db.select({ id: session.id }).from(session).where(eq(session.communityId, first.communityId));

            expect(refused).toMatchObject({ _tag: 'TooManyRemovedGamesError', imported: games });
            expect(refused).toHaveProperty('dates.length', games - 2);
            expect(left.map(({ id }) => id)).toContain(kept);
            expect(left).toHaveLength(3);
        })
    );

    it.effect('loads lists before the first import, day by day, in any order and only once', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const decidedAt = DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z'));

            const first = yield* parseApprovals([line('Гонзо', ids.other, 0), line('Гонзо', ids.other, 5)].join('\n'), testConfig);
            const second = yield* parseApprovals([line('Гонзо', ids.striker, 2), line('Олег', 777_001, 4)].join('\n'), testConfig);
            const outcome = Effect.fn('test.outcome')(function* (slug: string, lists: readonly (typeof first)[]) {
                const approvalService = yield* ApprovalService;

                yield* db.insert(community).values({ slug, name: slug });
                const loads = [];
                for (const rows of lists) {
                    const loaded = yield* approvalService.loadApprovals({ slug, rows, decidedAt });
                    loads.push(loaded);
                }
                const { communityId, entries, alias } = yield* load(slug);
                const compared = yield* approvalService.compareApprovals(slug, [...first, ...second]);
                const links = yield* db
                    .select(linkColumns)
                    .from(aliasLink)
                    .where(and(eq(aliasLink.communityId, communityId), eq(aliasLink.status, AliasLinkStatusEnum.APPROVED)));
                const gonzo = entries
                    .filter(({ entry }) => entry.aliasId === alias('гонзо')?.id && !entry.isGuest)
                    .map(({ entry, localDate }) => `${localDate} ${entry.resolvedBy} ${entry.personId}`);

                return { loads, gonzo, compared, days: links.map(({ during }) => during).toSorted() };
            });
            const forward = yield* outcome('before-a-fc', [first, second, first, second]);
            const backward = yield* outcome('before-b-fc', [second, first]);
            const other = yield* accountPerson(ids.other);
            const [unseen] = yield* db.select().from(telegramAccount).where(eq(telegramAccount.tgUserId, 777_001n));

            expect(forward.loads.map(({ stored }) => stored)).toEqual([2, 2, 0, 0]);
            expect(forward.days).toEqual([
                '[2025-05-01,2025-05-02)',
                '[2025-05-03,2025-05-04)',
                '[2025-05-05,2025-05-06)',
                '[2025-05-06,2025-05-07)'
            ]);
            expect(backward.days).toEqual(forward.days);
            expect(backward.gonzo).toEqual(forward.gonzo);
            expect(forward.gonzo.filter(entry => entry.includes('alias'))).toHaveLength(3);
            expect(forward.gonzo[1]).not.toContain(other);
            expect(forward.compared).toMatchObject({ rows: 4, kept: 4 });
            expect(unseen?.personId).toEqual(expect.any(String));
        })
    );
});

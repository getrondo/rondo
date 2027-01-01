import { layer, expect } from '@effect/vitest';
import { AliasLinkMethodEnum, AliasLinkStatusEnum, VoteChoiceEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { LinkEvidenceService, AliasService } from '@rondo/core';
import {
    DbService,
    session,
    attendance,
    sessionChange,
    lineupEntry,
    aliasLink,
    personAlias,
    importedPoll,
    pollVote,
    EntryResolutionEnum
} from '@rondo/db';
import { and, eq, inArray, asc } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';

import { GameDecisionService } from '../../src/approval/service/game-decision.service.ts';
import { parseGameDecisions } from '../../src/approval/util/parse-game-decisions.util.ts';
import { ImportService } from '../../src/import/service/import.service.ts';
import { snapshotFixture } from '../@generic/constant/snapshot-fixture.constant.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';
import { ImportTestLayer } from '../@generic/layer/import-test.layer.ts';
import { accountPerson } from '../@generic/util/account-person.util.ts';
import { message } from '../@generic/util/message.util.ts';

const { games, ids, dayOf, pollMessage, messages, pollIdIn, snapshotOf, load, namedOn } = snapshotFixture;
const isDouble = (index: number): boolean => index % 3 === 0;

const voters = (index: number): number[] => (isDouble(index) ? [ids.striker, ids.other] : [index % 2 === 0 ? ids.striker : ids.other]);

layer(ImportTestLayer, { timeout: 60_000 })('loading a snapshot', it => {
    it.effect('keeps a decided game after an import that says otherwise', () =>
        Effect.gen(function* () {
            const gameDecisionService = yield* GameDecisionService;
            const db = yield* DbService;
            const slug = 'decided-fc';
            const unclear = [
                message(950, '2025-05-12T09:00:00Z', {
                    text: undefined,
                    poll: { question: 'Сегодня, 19.00 North', answers: ['+', '-'], voters: [12, 1] }
                }),
                message(951, '2025-05-12T12:00:00Z', 'Он отменился')
            ];
            const source = [...messages.filter(({ id }) => id !== pollMessage(games - 1)), ...unclear];
            const first = yield* load(slug, source);
            const gameOn = Effect.fn('test.gameOn')(function* (localDate: string) {
                const [game] = yield* db
                    .select()
                    .from(session)
                    .where(and(eq(session.communityId, first.communityId), eq(session.localDate, localDate)));

                return game;
            });
            const inReview = yield* gameOn('2025-05-12');
            const decisions = yield* parseGameDecisions(
                '2025-05-12|football|played\n2025-05-02|football|cancelled\n1999-01-01|football|played'
            );
            const decidedAt = DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z'));
            const loaded = yield* gameDecisionService.loadGameDecisions({ slug, decisions, decidedAt });
            const withoutAttendance = yield* db
                .select()
                .from(attendance)
                .innerJoin(session, eq(session.id, attendance.sessionId))
                .where(and(eq(session.communityId, first.communityId), eq(session.localDate, '2025-05-02')));
            const again = yield* gameDecisionService.loadGameDecisions({ slug, decisions, decidedAt });
            const second = yield* load(slug, source);
            const played = yield* gameOn('2025-05-12');
            const cancelled = yield* gameOn('2025-05-02');
            const attended = yield* db
                .select()
                .from(attendance)
                .where(eq(attendance.sessionId, requiredId(cancelled?.id)));
            const changes = yield* db
                .select()
                .from(sessionChange)
                .where(eq(sessionChange.sessionId, requiredId(played?.id)));

            expect(inReview).toMatchObject({ status: 'cancelled', reviewReason: 'unclear_cancellation' });
            expect(loaded).toEqual({ decisions: 3, changed: 2, missing: ['1999-01-01|football'], ambiguous: [] });
            expect(again).toMatchObject({ changed: 0 });
            expect(played).toMatchObject({ id: inReview?.id, status: 'played', cancelReason: null, reviewReason: null });
            expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason: 'organizer' });
            expect(withoutAttendance).toEqual([]);
            expect(attended).toEqual([]);
            expect(changes).toHaveLength(1);
            expect(second.stats.sessions).toBe(first.stats.sessions);
        })
    );

    it.effect('rejects a game decision it does not understand', () =>
        Effect.gen(function* () {
            for (const line of ['2025-05-12|football|maybe', '12.05.2025|football|played', '2025-05-12|chess|played']) {
                const outcome = yield* Effect.exit(parseGameDecisions(line));
                expect(Exit.isFailure(outcome)).toBe(true);
            }
        })
    );

    it.effect('lets manual entries and players already listed win over an approval', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'pin-limits-fc';
            const first = yield* load(slug);
            const organizer = yield* accountPerson(ids.org);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            const entryOn = (found: typeof first, date: string, raw: string) =>
                found.entries.find(({ entry, localDate }) => localDate === date && entry.raw === raw)?.entry;
            yield* db
                .update(lineupEntry)
                .set({ personId: other, resolvedBy: EntryResolutionEnum.MANUAL })
                .where(eq(lineupEntry.id, requiredId(entryOn(first, '2025-05-01', 'Олег')?.id)));
            const row = { communityId: first.communityId, method: AliasLinkMethodEnum.OWNER_LIST, status: AliasLinkStatusEnum.APPROVED };
            yield* db.insert(aliasLink).values([
                { ...row, aliasId: requiredId(first.alias('олег')?.id), personId: striker, during: '[2025-05-01,2025-05-02)' },
                { ...row, aliasId: requiredId(first.alias('семен')?.id), personId: organizer, during: '[2025-05-02,2025-05-03)' }
            ]);
            const again = yield* load(slug);

            expect(entryOn(again, '2025-05-01', 'Олег')).toMatchObject({ personId: other, resolvedBy: 'manual' });
            expect(entryOn(again, '2025-05-02', 'Семён')?.personId).not.toBe(organizer);
            expect(entryOn(again, '2025-05-02', 'Я')?.personId).toBe(organizer);
        })
    );

    it.effect('gives a player with an approved nickname no second automatic one and keeps decided nicknames', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const slug = 'one-name-fc';
            const first = yield* load(slug);
            const striker = yield* accountPerson(ids.striker);
            const [unused] = yield* db
                .insert(personAlias)
                .values({ communityId: first.communityId, alias: 'Забытый', aliasNorm: 'забытый' })
                .returning();
            const row = { communityId: first.communityId, method: AliasLinkMethodEnum.ADMIN };
            yield* db.insert(aliasLink).values([
                {
                    ...row,
                    aliasId: requiredId(first.alias('олег')?.id),
                    personId: striker,
                    during: '[2030-01-01,2030-02-01)',
                    status: AliasLinkStatusEnum.APPROVED
                },
                { ...row, aliasId: requiredId(unused?.id), personId: striker, during: '(,)', status: AliasLinkStatusEnum.REJECTED }
            ]);
            const again = yield* load(slug);

            expect(first.stats.aliasLinks).toBe(1);
            expect(again.stats.aliasLinks).toBe(0);
            expect(again.alias('забытый')?.id).toBe(unused?.id);
        })
    );

    it.effect('links a shared nickname by votes unless the player was rejected for it', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;
            const db = yield* DbService;
            const slug = 'shared-votes-fc';

            const squads = messages.map(item =>
                item.id % 10 === 2
                    ? message(item.id, `2025-05-${dayOf((item.id - 2) / 10)}T12:00:00Z`, {
                          text: `Составы на сегодня, North:\n🟢Я, Вихрь\n🔵Олег${isDouble((item.id - 2) / 10) ? ', Вихрь' : ''}`,
                          authorId: ids.org
                      })
                    : item
            );
            const content = yield* snapshotOf(slug);
            const votes = Array.from({ length: games }, (_, index) =>
                voters(index).map(userId => ({
                    pollId: pollIdIn(slug, index),
                    userId,
                    choice: VoteChoiceEnum.YES,
                    votedAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-01T09:00:00Z'))
                }))
            ).flat();
            const run = importService.importMessages({
                config: { ...testConfig, slug },
                messages: squads,
                fileSha256: 'sha',
                snapshot: Option.fromNullishOr({ ...content, votes }),
                allowRemoval: true
            });
            const linked = yield* run;
            const [alias] = yield* db.select().from(personAlias).where(eq(personAlias.aliasNorm, 'вихрь'));
            yield* db.insert(aliasLink).values({
                communityId: requiredId(alias?.communityId),
                aliasId: requiredId(alias?.id),
                personId: yield* accountPerson(ids.other),
                during: '[2025-05-30,2025-06-01)',
                method: AliasLinkMethodEnum.ADMIN,
                status: AliasLinkStatusEnum.REJECTED
            });
            const outside = yield* run;
            yield* db
                .update(aliasLink)
                .set({ during: '[2025-05-04,2025-05-05)' })
                .where(and(eq(aliasLink.aliasId, requiredId(alias?.id)), eq(aliasLink.status, AliasLinkStatusEnum.REJECTED)));
            const rejected = yield* run;

            expect(linked.sharedEntries).toBe(15);
            expect(outside.sharedEntries).toBe(15);
            expect(rejected.sharedEntries).toBe(0);
        })
    );

    it.effect('stores reserve and other polls without turning their votes into participation', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;
            const db = yield* DbService;
            const slug = 'poll-kinds-fc';
            const content = yield* snapshotOf(slug);
            const posts = [
                message(970, '2025-05-02T09:00:00Z', {
                    text: undefined,
                    poll: { question: 'Сегодня, 19.00 North, резерв', answers: ['+', '-'] }
                }),
                message(971, '2025-05-02T09:30:00Z', {
                    text: undefined,
                    poll: { question: 'За кого болеем?', answers: ['За красных', 'За синих'] }
                })
            ];
            const extra = [970, 971].map(id => ({
                pollId: `kind-${id}`,
                userId: ids.other,
                choice: VoteChoiceEnum.YES,
                votedAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-02T10:00:00Z'))
            }));
            yield* importService.importMessages({
                config: { ...testConfig, slug },
                messages: [...messages, ...posts],
                fileSha256: 'sha',
                snapshot: Option.fromNullishOr({
                    ...content,
                    pollIdByMessage: new Map([...content.pollIdByMessage, [970, 'kind-970'], [971, 'kind-971']]),
                    votes: [...content.votes, ...extra]
                }),
                allowRemoval: true
            });
            const stored = yield* db
                .select({
                    pollId: importedPoll.pollId,
                    kind: importedPoll.kind,
                    gameOn: session.localDate,
                    votedFor: pollVote.sessionId
                })
                .from(importedPoll)
                .innerJoin(pollVote, eq(pollVote.pollId, importedPoll.pollId))
                .leftJoin(session, eq(session.id, importedPoll.sessionId))
                .where(inArray(importedPoll.pollId, ['kind-970', 'kind-971']))
                .orderBy(asc(importedPoll.pollId));

            expect(stored).toEqual([
                { pollId: 'kind-970', kind: 'reserve', gameOn: '2025-05-02', votedFor: null },
                { pollId: 'kind-971', kind: 'other', gameOn: null, votedFor: null }
            ]);
        })
    );

    it.effect('does not let an unreadable answer hide a yes vote from the evidence', () =>
        Effect.gen(function* () {
            const linkEvidenceService = yield* LinkEvidenceService;
            const db = yield* DbService;
            const { communityId, entries } = yield* load('readable-fc');
            const striker = yield* accountPerson(ids.striker);
            const sessionId = requiredId(entries.find(({ localDate }) => localDate === '2025-05-04')?.entry.sessionId);
            yield* db.insert(pollVote).values({
                pollId: 'readable-later',
                tgUserId: BigInt(ids.striker),
                sessionId,
                choice: VoteChoiceEnum.OTHER,
                votedAt: DateTime.toDate(DateTime.makeUnsafe('2025-06-01T09:00:00Z'))
            });
            const { squads } = yield* linkEvidenceService.load(communityId);

            expect(squads.find(squad => squad.sessionId === sessionId)?.yes?.has(striker)).toBe(true);
        })
    );

    it.effect('prefers the narrowest approval, changes only what differs and names a player once per game', () =>
        Effect.gen(function* () {
            const aliasService = yield* AliasService;
            const db = yield* DbService;
            const slug = 'narrow-fc';
            const first = yield* load(slug);
            const striker = yield* accountPerson(ids.striker);
            const other = yield* accountPerson(ids.other);
            const row = { communityId: first.communityId, method: AliasLinkMethodEnum.OWNER_LIST, status: AliasLinkStatusEnum.APPROVED };
            const aliasId = (norm: string) => requiredId(first.alias(norm)?.id);
            yield* db.insert(aliasLink).values([
                { ...row, aliasId: aliasId('гонзо'), personId: other, during: '[2025-05-02,2025-05-03)' },
                { ...row, aliasId: aliasId('гонзо'), personId: striker, during: '(,)' },
                { ...row, aliasId: aliasId('семен'), personId: other, during: '(,)' },
                { ...row, aliasId: aliasId('олег'), personId: striker, during: '[2025-05-03,2025-05-04)' }
            ]);
            const namesOn = (date: string) =>
                namedOn(first.communityId, date, [striker, other]).pipe(
                    Effect.map(rows =>
                        rows.map(({ raw, personId, resolvedBy }) => [raw, personId === striker ? 'striker' : 'other', resolvedBy])
                    )
                );
            const before = yield* namesOn('2025-05-03');
            const changed = yield* aliasService.applyApproved(first.communityId);
            const attended = yield* db
                .select()
                .from(attendance)
                .innerJoin(session, eq(session.id, attendance.sessionId))
                .where(and(eq(session.communityId, first.communityId), eq(attendance.personId, striker)));
            const again = yield* aliasService.applyApproved(first.communityId);
            const pinned = yield* Effect.all([namesOn('2025-05-01'), namesOn('2025-05-02'), namesOn('2025-05-03')], { concurrency: 1 });
            yield* load(slug);
            const imported = yield* Effect.all([namesOn('2025-05-01'), namesOn('2025-05-02'), namesOn('2025-05-03')], { concurrency: 1 });

            expect(before).toEqual([['Гонзо', 'striker', 'vote']]);
            expect(pinned).toEqual([[['Гонзо', 'striker', 'alias']], [['Гонзо', 'other', 'alias']], [['Олег', 'striker', 'alias']]]);
            expect(imported).toEqual(pinned);
            expect(changed).toBeGreaterThan(0);
            expect(again).toBe(0);
            expect(attended).toHaveLength(10);
        })
    );
});

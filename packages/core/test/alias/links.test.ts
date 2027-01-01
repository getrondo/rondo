import { expect, layer } from '@effect/vitest';
import { type CommunityIdType, type PersonIdType, RankingEnum, RecordSourceEnum, VoteChoiceEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, attendance, auditLog, lineupEntry, person, personAlias, pollVote, session, EntryResolutionEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { AliasLinkService } from '../../src/alias/service/alias-link.service.ts';
import { LinkEvidenceService } from '../../src/alias/service/link-evidence.service.ts';
import { IngestService } from '../../src/ingest/service/ingest.service.ts';
import { PersonMergeService } from '../../src/person/service/person-merge.service.ts';
import { PersonService } from '../../src/person/service/person.service.ts';
import { VoteService } from '../../src/signup/service/vote.service.ts';
import { ParticipationService } from '../../src/statistic/service/participation.service.ts';
import { StatisticService } from '../../src/statistic/service/statistic.service.ts';
import { CoreTestLayer, seedConfig } from '../../src/testing.ts';
import { seedAliases } from '../@generic/util/seed-aliases.util.ts';

const nextLineupAt = new Date('2026-05-11T15:00:00Z');
const firstVote = new Date('2026-05-01T00:00:00Z');
const laterVote = new Date('2026-05-02T10:00:00Z');
const earlierVote = new Date('2026-05-01T10:00:00Z');
const range = { from: '2026-01-01', to: '2026-12-31' };

const gamesOf = Effect.fn('test.gamesOf')(function* (communityId: CommunityIdType) {
    const participationService = yield* ParticipationService;

    const leaders = yield* participationService.topPlayers(communityId, range, { by: RankingEnum.ATTENDANCE, limit: 50 });
    return Object.fromEntries(leaders.map(({ name, games }) => [name, games]));
});

const recordedOf = Effect.fn('test.recordedOf')(function* (communityId: CommunityIdType, personId: PersonIdType) {
    const participationService = yield* ParticipationService;

    const { total } = yield* participationService.statistics(communityId, personId);

    return { games: total.games.attendanceRecorded };
});

const nameOf = Effect.fn('test.nameOf')(function* (personId: PersonIdType) {
    const db = yield* DbService;
    const [row] = yield* db.select({ name: person.displayName }).from(person).where(eq(person.id, personId));

    return row?.name;
});

layer(CoreTestLayer, { timeout: 60_000 })('alias links', it => {
    it.effect('links and unlinks a nickname, restores the counts and keeps names out of the audit log', () =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const personService = yield* PersonService;
            const db = yield* DbService;
            const { communityId, account, aliasId } = yield* seedAliases('link-fc', 100n, '🟢Я, Гонзо +1\n🔵Олег, Семён');
            const before = yield* gamesOf(communityId);
            const target = { communityId, aliasId: aliasId('гонзо'), actorPersonId: null };

            yield* aliasLinkService.linkAlias({ ...target, personId: account });
            const linkedName = yield* nameOf(account);
            const linkedGames = yield* recordedOf(communityId, account);
            const [guest] = yield* db.select().from(lineupEntry).where(eq(lineupEntry.guestOfPersonId, account));
            yield* personService.rename({ communityId, personId: account, displayName: 'Chosen', actorPersonId: null });
            yield* aliasLinkService.unlinkAlias(target);
            const renamed = yield* nameOf(account);
            const audit = yield* db
                .select()
                .from(auditLog)
                .where(and(eq(auditLog.communityId, communityId), eq(auditLog.entityType, 'alias')));

            expect(linkedName).toBe('Гонзо');
            expect(linkedGames).toMatchObject({ games: 1 });
            expect(guest?.resolvedBy).toBe('guest');
            const savedGames = yield* gamesOf(communityId);
            expect(savedGames).toEqual(before);
            expect(renamed).toBe('Chosen');
            expect(audit.map(({ action }) => action).toSorted()).toEqual(['alias.link', 'alias.unlink']);
            expect(JSON.stringify(audit)).not.toContain('Гонзо');
        })
    );

    it.effect('refuses a link when the player is already in the same line-up', () =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;

            const { communityId, account, aliasId, organizer } = yield* seedAliases('refuse-fc', 110n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const link = (norm: string, personId: PersonIdType) =>
                aliasLinkService.linkAlias({ communityId, aliasId: aliasId(norm), personId, actorPersonId: null });

            yield* link('гонзо', account);
            const sameAlias = yield* Effect.flip(link('олег', account));
            const self = yield* Effect.flip(link('олег', organizer));

            expect(sameAlias._tag).toBe('ActionFailedError');
            expect(self._tag).toBe('ActionFailedError');
        })
    );

    it.effect('marks a nickname shared after two games, links it per entry and offers it for review', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const aliasLinkService = yield* AliasLinkService;
            const linkEvidenceService = yield* LinkEvidenceService;
            const db = yield* DbService;
            const lineup = '🟢Я, Зорро\n🔵Олег, Зорро';
            const { communityId, account, aliasId, sessionId, organizer } = yield* seedAliases('shared-fc', 120n, lineup);
            const once = yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId));
            yield* ingestService.groupMessage(communityId, seedConfig('shared-fc'), {
                chatId: -120n,
                isMain: true,
                messageId: 2,
                sentAt: nextLineupAt,
                senderPersonId: organizer,
                senderTgUserId: 120n,
                senderName: 'Org',
                isTrusted: true,
                text: `Составы на сегодня, North:\n${lineup}`
            });
            const games = yield* db.select({ id: session.id }).from(session).where(eq(session.communityId, communityId));
            yield* db.insert(pollVote).values(
                games.map(({ id }) => ({
                    pollId: `shared-${id}`,
                    tgUserId: 121n,
                    sessionId: id,
                    choice: VoteChoiceEnum.YES,
                    votedAt: firstVote
                }))
            );
            const suggestions = yield* linkEvidenceService.suggest(communityId, 10);
            const twice = yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId));
            const ranked = yield* gamesOf(communityId);
            const refused = yield* Effect.flip(
                aliasLinkService.linkAlias({ communityId, aliasId: aliasId('зорро'), personId: account, actorPersonId: null })
            );
            const review = yield* aliasLinkService.reviewEntries(communityId, 20);
            const [offered, twin] = review.filter(entry => entry.shared && entry.sessionId === sessionId);
            const target = { communityId, entryId: requiredId(offered?.entryId), actorPersonId: null };
            yield* aliasLinkService.linkEntry({ ...target, personId: account });
            const sameGame = yield* Effect.flip(
                aliasLinkService.linkEntry({ ...target, entryId: requiredId(twin?.entryId), personId: account })
            );
            const linked = yield* recordedOf(communityId, account);
            yield* aliasLinkService.unlinkEntry(target);
            const unlinked = yield* recordedOf(communityId, account);

            expect(once).toHaveLength(3);
            expect(twice).toHaveLength(2);
            expect(Object.keys(ranked).toSorted()).toEqual(['Org', 'Олег']);
            expect(refused).toMatchObject({ _tag: 'ActionFailedError', failure: { code: 'nickname_shared' } });
            expect(review.filter(entry => entry.shared)).toHaveLength(4);
            expect(offered?.candidatePersonIds).toEqual([account]);
            expect(sameGame._tag).toBe('ActionFailedError');
            expect(linked).toMatchObject({ games: 1 });
            expect(unlinked).toMatchObject({ games: 0 });
            const names = suggestions.map(suggestion => suggestion.alias);
            expect(names).toContain('Олег');
            expect(names).not.toContain('Зорро');
        })
    );

    it.effect.each([
        { resolvedBy: EntryResolutionEnum.VOTE, orgId: 180n },
        { resolvedBy: EntryResolutionEnum.ALIAS, orgId: 320n }
    ])('keeps an entry linked by $resolvedBy and undone by an admin as a manual record', ({ resolvedBy, orgId }) =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const db = yield* DbService;
            const { communityId, account, aliasId, sessionId } = yield* seedAliases(
                `${resolvedBy}-undo-fc`,
                orgId,
                '🟢Я, Гонзо\n🔵Олег, Семён'
            );
            const ofAlias = and(eq(lineupEntry.aliasId, aliasId('гонзо')), eq(lineupEntry.sessionId, sessionId));
            const [entry] = yield* db.update(lineupEntry).set({ personId: account, resolvedBy }).where(ofAlias).returning();
            yield* aliasLinkService.unlinkEntry({ communityId, entryId: requiredId(entry?.id), actorPersonId: null });
            const [undone] = yield* db.select().from(lineupEntry).where(ofAlias);

            expect(undone?.resolvedBy).toBe('manual');
            expect(undone?.personId).not.toBe(account);
        })
    );

    it.effect('lists yes voters in time order, separate from attendance', () =>
        recordTelegram(function* () {
            const voteService = yield* VoteService;
            const db = yield* DbService;
            const { communityId, account, organizer, sessionId } = yield* seedAliases('votes-fc', 170n, '🟢Я, Гонзо\n🔵Олег, Семён');
            yield* db.insert(pollVote).values([
                { pollId: 'votes-1', tgUserId: 171n, sessionId, choice: VoteChoiceEnum.YES, votedAt: laterVote },
                { pollId: 'votes-1', tgUserId: 170n, sessionId, choice: VoteChoiceEnum.YES, votedAt: earlierVote }
            ]);
            const voters = yield* voteService.signedUp(sessionId);

            expect(voters.map(({ personId }) => personId)).toEqual([organizer, account]);
            const attendanceCount = yield* recordedOf(communityId, account);
            expect(attendanceCount).toMatchObject({ games: 0 });
        })
    );

    it.effect('hides persons left behind by a removed nickname from search and rankings', () =>
        recordTelegram(function* () {
            const personService = yield* PersonService;
            const statisticService = yield* StatisticService;
            const db = yield* DbService;
            const { communityId } = yield* seedAliases('orphan-fc', 200n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const [orphan] = yield* db
                .insert(person)
                .values({ displayName: 'Сирота', source: RecordSourceEnum.IMPORT })
                .returning({ id: person.id });
            const name = { communityId, personId: orphan?.id, guestPersonId: orphan?.id, alias: 'Сирота', aliasNorm: 'сирота' };
            const [nickname] = yield* db.insert(personAlias).values(name).returning({ id: personAlias.id });
            yield* db.delete(personAlias).where(eq(personAlias.id, requiredId(nickname?.id)));
            const [stored] = yield* db
                .select()
                .from(person)
                .where(eq(person.id, requiredId(orphan?.id)));

            expect(stored?.displayName).toBe('Сирота');
            const orphans = yield* personService.search(communityId, 'Сирота', 10);
            expect(orphans).toEqual([]);
            const savedGames = yield* gamesOf(communityId);
            expect(Object.keys(savedGames)).not.toContain('Сирота');
            expect(
                yield* statisticService.inactivePlayers(communityId, { notSince: '2027-01-01', minGames: 0, limit: 50 })
            ).not.toContainEqual(expect.objectContaining({ name: 'Сирота' }));
        })
    );

    it.effect('undoes a link after the guest was merged into the linked player', () =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const personMergeService = yield* PersonMergeService;
            const db = yield* DbService;
            const { communityId, account, aliasId } = yield* seedAliases('undo-merge-fc', 220n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const target = { communityId, aliasId: aliasId('гонзо'), actorPersonId: null };
            const aliasNow = () => db.select().from(personAlias).where(eq(personAlias.id, target.aliasId));
            const [before] = yield* aliasNow();
            yield* aliasLinkService.linkAlias({ ...target, personId: account });
            yield* personMergeService.merge({
                communityId,
                fromPersonId: requiredId(before?.guestPersonId),
                intoPersonId: account,
                actorPersonId: null
            });
            const [merged] = yield* aliasNow();
            yield* aliasLinkService.unlinkAlias(target);
            const [undone] = yield* aliasNow();

            expect(merged?.personId).toBe(account);
            expect(merged?.guestPersonId).not.toBe(account);
            expect(undone?.personId).not.toBe(account);
            const attendanceCount = yield* recordedOf(communityId, account);
            expect(attendanceCount).toMatchObject({ games: 0 });
        })
    );

    it.effect('refuses to link a nickname that an import removed', () =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const db = yield* DbService;
            const { communityId, account } = yield* seedAliases('gone-alias-fc', 250n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const [unused] = yield* db.insert(personAlias).values({ communityId, alias: 'Лишний', aliasNorm: 'лишний' }).returning();
            const link = aliasLinkService.linkAlias({
                communityId,
                aliasId: requiredId(unused?.id),
                personId: account,
                actorPersonId: null
            });
            yield* db.delete(personAlias).where(eq(personAlias.id, requiredId(unused?.id)));
            const refused = yield* Effect.flip(link);

            expect(refused._tag).toBe('ActionFailedError');
        })
    );

    it.effect('does not let an unreadable answer hide an earlier yes vote', () =>
        recordTelegram(function* () {
            const voteService = yield* VoteService;
            const db = yield* DbService;
            const { account, sessionId } = yield* seedAliases('hidden-yes-fc', 340n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const vote = { tgUserId: 341n, sessionId };
            yield* db.insert(pollVote).values([
                { ...vote, pollId: 'hidden-1', choice: VoteChoiceEnum.YES, votedAt: earlierVote },
                { ...vote, pollId: 'hidden-2', choice: VoteChoiceEnum.OTHER, votedAt: laterVote }
            ]);

            const signed = yield* voteService.signedUp(sessionId);
            expect(signed.map(({ personId }) => personId)).toEqual([account]);
        })
    );
});

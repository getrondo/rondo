import { expect, layer } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import {
    type SessionIdType,
    LocaleEnum,
    MembershipStatusEnum,
    RankingEnum,
    RecordSourceEnum,
    SessionStatusEnum,
    VoteChoiceEnum
} from '@rondo/contracts';
import {
    DbService,
    attendance,
    importedPoll,
    lineupEntry,
    pollVote,
    session,
    signup,
    telegramPoll,
    AttendanceOutcomeEnum,
    EntryResolutionEnum,
    ImportedPollKindEnum
} from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { countOf } from '../../src/@generic/util/count-of.util.ts';
import {
    IngestService,
    TelegramAccountService,
    SessionService,
    VoteService,
    ParticipationService,
    StatisticService,
    coverageText
} from '../../src/index.ts';
import { ParticipationRepository } from '../../src/statistic/repository/participation.repository.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';

const gameLabels = (locale: LocaleEnum) => [1, 2, 5, 11, 21, 22, 112].map(count => countOf(locale, 'games', count));

const pollOf = (pollId: string, sessionId: SessionIdType, options: readonly string[]) => ({
    pollId,
    chatId: -6000n,
    isMain: true,
    messageId: 1,
    sessionId,
    options
});

const fixtureDate = (iso: string) => new Date(iso);
const range = { from: '2026-01-01', to: '2026-12-31' };
const player = 500n;

const answer = Effect.fn('test.answer')(function* (pollId: string, optionIds: readonly number[]) {
    const voteService = yield* VoteService;
    return yield* voteService.applyAnswer({ pollId, user: { id: player + 6000n, firstName: 'Player' }, optionIds });
});

const seeded = Effect.fn('test.seeded')(function* (slug: string, base: bigint) {
    const ingestService = yield* IngestService;

    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const { communityId } = yield* seedCommunity(seedConfig(slug));
    const organizer = yield* telegramAccountService.upsert({ id: base, firstName: 'Org' });
    const personId = yield* telegramAccountService.syncMember(
        communityId,
        { id: player + base, firstName: 'Player', username: `player${base}` },
        MembershipStatusEnum.ACTIVE
    );
    let messageId = 0;
    const addGame = Effect.fn('test.addGame')(function* (localDate: string) {
        const sessionService = yield* SessionService;

        const sessionId = yield* sessionService.create({
            communityId,
            timezone: 'Europe/Vienna',
            localDate,
            localTime: '19:00',
            venueId: null,
            capacityMax: null,
            title: null,
            actorPersonId: null
        });
        yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));

        return sessionId;
    });
    const postSquad = Effect.fn('test.postSquad')(function* (localDate: string, names: string) {
        messageId += 1;
        yield* ingestService.groupMessage(communityId, seedConfig(slug), {
            chatId: -base,
            isMain: true,
            messageId,
            sentAt: fixtureDate(`${localDate}T15:00:00Z`),
            senderPersonId: organizer,
            senderTgUserId: base,
            senderName: 'Org',
            isTrusted: true,
            text: `Составы на сегодня, 19.00:\n🟢Я, ${names}\n🔵Олег, Семён`
        });
    });
    const addPoll = Effect.fn('test.addPoll')(function* (input: {
        readonly sessionId: SessionIdType | null;
        readonly choice: VoteChoiceEnum;
        readonly kind?: ImportedPollKindEnum;
        readonly answers?: number;
        readonly postedAt?: string;
    }) {
        messageId += 1;
        const pollId = `${slug}-${messageId}`;
        const kind = input.kind ?? ImportedPollKindEnum.PARTICIPATION;
        const postedAt = fixtureDate(input.postedAt ?? '2026-05-01T10:00:00Z');
        yield* db
            .insert(importedPoll)
            .values({ pollId, communityId, sessionId: input.sessionId, messageId, postedAt, kind, answers: input.answers ?? 2 });
        yield* db.insert(pollVote).values({
            pollId,
            tgUserId: player + base,
            sessionId: kind === ImportedPollKindEnum.PARTICIPATION ? input.sessionId : null,
            choice: input.choice,
            votedAt: postedAt
        });
    });

    return { communityId, personId, addGame, addPoll, postSquad, username: `@player${base}` };
});

layer(ParticipationRepository.layer.pipe(Layer.provideMerge(CoreTestLayer)), { timeout: 60_000 })(
    'participation and squads as separate data points',
    it => {
        it.effect('counts a yes vote without a squad, with two polls for one game', () =>
            recordTelegram(function* () {
                const participationService = yield* ParticipationService;

                const { communityId, personId, addGame, addPoll } = yield* seeded('polls-fc', 1000n);
                const sessionId = yield* addGame('2026-05-04');
                yield* addPoll({ sessionId, choice: VoteChoiceEnum.YES });
                yield* addPoll({ sessionId, choice: VoteChoiceEnum.YES, answers: 4 });
                const { total } = yield* participationService.statistics(communityId, personId);

                expect(total.polls).toEqual({
                    unit: 'polls',
                    answered: 2,
                    participationYes: 2,
                    participationYesTwoAnswers: 1,
                    participationYesMoreAnswers: 1,
                    participationNo: 0,
                    participationUnreadable: 0,
                    reserveYes: 0
                });
                expect(total.games).toMatchObject({ unit: 'games', withYesVote: 1, namedInSquad: 0, yesWithoutPostedSquad: 1 });
            })
        );

        it.effect('keeps a squad entry without a vote, a no vote in a squad and a yes vote outside the squad apart', () =>
            recordTelegram(function* () {
                const participationRepository = yield* ParticipationRepository;
                const participationService = yield* ParticipationService;

                const { communityId, personId, addGame, addPoll, postSquad, username } = yield* seeded('squads-fc', 2000n);
                yield* addGame('2026-05-04');
                yield* postSquad('2026-05-04', username);
                const withNo = yield* addGame('2026-05-11');
                yield* addPoll({ sessionId: withNo, choice: VoteChoiceEnum.NO });
                yield* postSquad('2026-05-11', username);
                const outside = yield* addGame('2026-05-18');
                yield* addPoll({ sessionId: outside, choice: VoteChoiceEnum.YES });
                yield* postSquad('2026-05-18', 'Гонзо');
                const polls = yield* participationRepository.pollsFor(communityId, personId);
                const games = yield* participationRepository.gamesFor(communityId, personId, polls);

                const { total } = yield* participationService.statistics(communityId, personId);

                expect(games.map(({ localDate, vote, squad }) => [localDate, vote, squad])).toEqual([
                    ['2026-05-04', 'none', 'named'],
                    ['2026-05-11', 'no', 'named'],
                    ['2026-05-18', 'yes', 'not_named']
                ]);
                expect(games[0]).toMatchObject({ polls: [], attendance: 'attended', attendanceSource: 'bot' });
                expect(games[0]?.squadMessageId).not.toBeNull();
                expect(games[2]?.polls).toMatchObject([{ choice: 'yes', answers: 2, source: 'imported' }]);
                expect(total.games).toMatchObject({
                    withYesVote: 1,
                    namedInSquad: 2,
                    yesAndInSquad: 0,
                    yesButNotInSquad: 1,
                    inSquadWithoutVote: 1,
                    inSquadDespiteNo: 1
                });
            })
        );

        it.effect('tells an unreadable answer from no vote and keeps reserve polls apart', () =>
            recordTelegram(function* () {
                const participationRepository = yield* ParticipationRepository;
                const participationService = yield* ParticipationService;

                const { communityId, personId, addGame, addPoll } = yield* seeded('unreadable-fc', 3000n);
                const sessionId = yield* addGame('2026-05-04');
                yield* addPoll({ sessionId, choice: VoteChoiceEnum.OTHER, answers: 5 });
                yield* addPoll({ sessionId, choice: VoteChoiceEnum.YES, kind: ImportedPollKindEnum.RESERVE });
                yield* addPoll({
                    sessionId: null,
                    choice: VoteChoiceEnum.YES,
                    kind: ImportedPollKindEnum.OTHER,
                    postedAt: '2025-03-01T10:00:00Z'
                });
                const answers = yield* participationRepository.pollsFor(communityId, personId);
                const games = yield* participationRepository.gamesFor(communityId, personId, answers);

                const { total, years } = yield* participationService.statistics(communityId, personId);

                expect(games.map(({ vote, reserve }) => [vote, reserve.length])).toEqual([['unreadable', 1]]);
                expect(total.polls).toMatchObject({ answered: 3, participationYes: 0, participationUnreadable: 1, reserveYes: 1 });
                expect(total.games).toMatchObject({ withYesVote: 0 });
                expect(years.map(({ year, polls }) => [year, polls.answered])).toEqual([
                    ['2025', 1],
                    ['2026', 2]
                ]);
            })
        );

        it.effect('ranks by the chosen data point, participation by default', () =>
            recordTelegram(function* () {
                const participationService = yield* ParticipationService;
                const statisticService = yield* StatisticService;

                const { communityId, personId, addGame, addPoll, postSquad } = yield* seeded('ranking-fc', 4000n);
                const sessionId = yield* addGame('2026-05-04');
                yield* addPoll({ sessionId, choice: VoteChoiceEnum.YES });
                yield* addPoll({ sessionId, choice: VoteChoiceEnum.YES });
                yield* postSquad('2026-05-04', 'Гонзо');
                const byPolls = yield* participationService.topPlayers(communityId, range, { limit: 5 });
                const bySquads = yield* participationService.topPlayers(communityId, range, { by: RankingEnum.SQUADS, limit: 5 });
                const history = yield* statisticService.playerHistory(communityId, personId);
                const coverage = yield* statisticService.coverage(communityId, range);

                expect(byPolls.map(({ personId: id, games }) => [id, games])).toEqual([[personId, 1]]);
                expect(bySquads.map(({ name }) => name)).toContain('Гонзо');
                expect(bySquads.map(({ personId: id }) => id)).not.toContain(personId);
                expect(history).toMatchObject({ name: 'Player', total: { games: { withYesVote: 1, namedInSquad: 0 } } });
                expect(coverage).toEqual({ playedGames: 1, gamesWithSquad: 1, gamesWithPoll: 1 });
                expect(coverageText(LocaleEnum.UK, coverage)).toBe('Усього 1 гра: з опитуванням — 1, з опублікованим складом — 1.');
            })
        );

        it.effect('uses the right plural forms', () =>
            Effect.sync(() => {
                expect(gameLabels(LocaleEnum.UK)).toEqual(['1 гра', '2 гри', '5 ігор', '11 ігор', '21 гра', '22 гри', '112 ігор']);
                expect(gameLabels(LocaleEnum.EN)).toEqual([
                    '1 game',
                    '2 games',
                    '5 games',
                    '11 games',
                    '21 games',
                    '22 games',
                    '112 games'
                ]);
                expect(gameLabels(LocaleEnum.DE)).toEqual([
                    '1 Spiel',
                    '2 Spiele',
                    '5 Spiele',
                    '11 Spiele',
                    '21 Spiele',
                    '22 Spiele',
                    '112 Spiele'
                ]);
            })
        );

        it.effect('counts every combination of vote and squad in its own field and year', () =>
            recordTelegram(function* () {
                const participationService = yield* ParticipationService;

                const { communityId, personId, addGame, addPoll, postSquad, username } = yield* seeded('combinations-fc', 5000n);
                const combine = Effect.fn('test.combine')(function* (
                    date: string,
                    choice: VoteChoiceEnum.YES | VoteChoiceEnum.NO | null,
                    squad: string | null
                ) {
                    const sessionId = yield* addGame(date);

                    if (isDefined(choice)) {
                        yield* addPoll({ sessionId, choice, postedAt: `${date}T08:00:00Z` });
                    }

                    if (isDefined(squad)) {
                        yield* postSquad(date, squad);
                    }
                });
                yield* combine('2025-05-05', VoteChoiceEnum.YES, null);
                yield* combine('2026-05-04', VoteChoiceEnum.YES, username);
                yield* combine('2026-05-11', VoteChoiceEnum.YES, null);
                yield* combine('2026-05-18', VoteChoiceEnum.YES, null);
                yield* combine('2026-05-25', VoteChoiceEnum.YES, 'Гонзо');
                yield* combine('2026-06-01', VoteChoiceEnum.NO, username);
                yield* combine('2026-06-08', VoteChoiceEnum.NO, username);
                yield* combine('2026-06-15', null, username);
                yield* combine('2026-06-22', VoteChoiceEnum.NO, null);
                const { total, years } = yield* participationService.statistics(communityId, personId);

                expect(total.games).toEqual({
                    unit: 'games',
                    withYesVote: 5,
                    namedInSquad: 4,
                    yesAndInSquad: 1,
                    yesWithoutPostedSquad: 3,
                    yesButNotInSquad: 1,
                    inSquadWithoutVote: 1,
                    inSquadDespiteNo: 2,
                    attendanceRecorded: 4
                });
                expect(total.polls).toMatchObject({ answered: 8, participationYes: 5, participationNo: 3 });
                expect(years.map(({ year, polls, games }) => [year, polls.answered, games.withYesVote, games.namedInSquad])).toEqual([
                    ['2025', 1, 1, 0],
                    ['2026', 7, 4, 4]
                ]);
            })
        );

        it.effect('reads the answers of bot polls poll by poll, and a retracted answer is none', () =>
            recordTelegram(function* () {
                const participationService = yield* ParticipationService;
                const db = yield* DbService;
                const { communityId, personId, addGame } = yield* seeded('bot-poll-fc', 6000n);
                const game = yield* addGame('2026-05-04');
                const older = yield* addGame('2026-05-11');
                yield* db.update(session).set({ status: SessionStatusEnum.OPEN }).where(eq(session.communityId, communityId));

                yield* db
                    .insert(telegramPoll)
                    .values([
                        pollOf('bot-first', game, ['in', 'out']),
                        pollOf('bot-second', game, ['in', 'out']),
                        pollOf('bot-third', game, ['in', 'out']),
                        pollOf('bot-older', older, ['in', 'gk', 'out'])
                    ]);

                yield* answer('bot-first', [1]);
                yield* answer('bot-first', [0]);
                yield* answer('bot-second', [1]);
                yield* answer('bot-older', [1]);
                const { total } = yield* participationService.statistics(communityId, personId);
                const ranking = yield* participationService.topPlayers(communityId, range, { limit: 5 });
                yield* answer('bot-older', []);
                const retracted = yield* participationService.statistics(communityId, personId);
                const [seat] = yield* db.select().from(signup).where(eq(signup.sessionId, older));

                expect(total.polls).toMatchObject({
                    answered: 3,
                    participationYes: 2,
                    participationYesTwoAnswers: 1,
                    participationYesMoreAnswers: 1,
                    participationNo: 1
                });
                expect(total.games.withYesVote).toBe(2);
                expect(ranking.map(({ games }) => games)).toEqual([2]);
                expect(retracted.total.polls).toMatchObject({ answered: 2, participationYesMoreAnswers: 0 });
                expect(seat?.status).toBe('out');
            })
        );

        it.effect('counts late players and those who left early as recorded attendance, like the ranking', () =>
            recordTelegram(function* () {
                const participationService = yield* ParticipationService;
                const db = yield* DbService;
                const { communityId, personId, addGame } = yield* seeded('outcomes-fc', 8000n);
                const sessionIds: SessionIdType[] = [];
                for (const date of ['2026-05-04', '2026-05-11', '2026-05-18', '2026-05-25']) {
                    const id = yield* addGame(date);
                    sessionIds.push(id);
                }
                const outcomes = [
                    AttendanceOutcomeEnum.ATTENDED,
                    AttendanceOutcomeEnum.LATE,
                    AttendanceOutcomeEnum.LEFT_EARLY,
                    AttendanceOutcomeEnum.NO_SHOW
                ] as const;
                yield* db.insert(attendance).values(
                    sessionIds.map((sessionId, index) => ({
                        sessionId,
                        personId,
                        outcome: outcomes[index] ?? AttendanceOutcomeEnum.ATTENDED,
                        source: RecordSourceEnum.MANUAL
                    }))
                );
                const { total } = yield* participationService.statistics(communityId, personId);
                const ranking = yield* participationService.topPlayers(communityId, range, { by: RankingEnum.ATTENDANCE, limit: 5 });

                expect(total.games.attendanceRecorded).toBe(3);
                expect(ranking.map(({ games }) => games)).toEqual([3]);
            })
        );

        it.effect('counts a squad with only unidentified players as a posted squad', () =>
            recordTelegram(function* () {
                const statisticService = yield* StatisticService;
                const db = yield* DbService;
                const { communityId, addGame } = yield* seeded('unidentified-fc', 7000n);
                const sessionId = yield* addGame('2026-05-04');
                yield* db
                    .insert(lineupEntry)
                    .values({ sessionId, messageId: 1, teamOrdinal: 1, position: 1, raw: 'Кто-то', resolvedBy: EntryResolutionEnum.GUEST });

                const coverage = yield* statisticService.coverage(communityId, range);
                expect(coverage).toMatchObject({ playedGames: 1, gamesWithSquad: 1 });
            })
        );
    }
);

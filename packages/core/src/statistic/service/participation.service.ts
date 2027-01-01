import { type CommunityIdType, type PersonIdType, RankingEnum, SessionStatusEnum, VoteChoiceEnum } from '@rondo/contracts';
import { pollVote, session, telegramAccount, DbService, attendance, lineupEntry, person } from '@rondo/db';
import { desc, eq, and, asc, inArray, gt, between, countDistinct } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { playedOutcomes } from '../constant/played-outcomes.constant.ts';
import { ParticipationRepository } from '../repository/participation.repository.ts';
import { summarize } from '../util/summarize.util.ts';

import type { DateRangeInterface } from '../interface/date-range.interface.ts';

const yearOf = (date: string): string => date.slice(0, 4);

export class ParticipationService extends Context.Service<ParticipationService>()('@rondo/core/ParticipationService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const participationRepository = yield* ParticipationRepository;

        const statistics = Effect.fn('ParticipationService.statistics')(function* (communityId: CommunityIdType, personId: PersonIdType) {
            const polls = yield* participationRepository.pollsFor(communityId, personId);
            const games = yield* participationRepository.gamesFor(communityId, personId, polls);

            const years = [
                ...new Set([...polls.map(({ postedOn }) => yearOf(postedOn)), ...games.map(({ localDate }) => yearOf(localDate))])
            ];

            return {
                total: summarize(polls, games),
                years: years.toSorted().map(year =>
                    Object.assign(
                        summarize(
                            polls.filter(({ postedOn }) => yearOf(postedOn) === year),
                            games.filter(({ localDate }) => yearOf(localDate) === year)
                        ),
                        { year }
                    )
                )
            };
        });

        const topPlayers = Effect.fn('ParticipationService.topPlayers')(function* (
            communityId: CommunityIdType,
            range: DateRangeInterface,
            { by = RankingEnum.PARTICIPATION, limit }: { readonly by?: RankingEnum; readonly limit: number }
        ) {
            const games = countDistinct(session.id);
            const inRange = and(eq(session.communityId, communityId), between(session.localDate, range.from, range.to));
            const columns = { personId: person.id, name: person.displayName, games };
            const order = [desc(games), asc(person.displayName)] as const;

            if (by === RankingEnum.SQUADS) {
                return yield* db
                    .select(columns)
                    .from(lineupEntry)
                    .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                    .innerJoin(person, eq(person.id, lineupEntry.personId))
                    .where(and(inRange, gt(lineupEntry.teamOrdinal, 0)))
                    .groupBy(person.id)
                    .orderBy(...order)
                    .limit(limit);
            }

            if (by === RankingEnum.ATTENDANCE) {
                return yield* db
                    .select(columns)
                    .from(attendance)
                    .innerJoin(session, eq(session.id, attendance.sessionId))
                    .innerJoin(person, eq(person.id, attendance.personId))
                    .where(and(inRange, inArray(attendance.outcome, playedOutcomes), eq(session.status, SessionStatusEnum.PLAYED)))
                    .groupBy(person.id)
                    .orderBy(...order)
                    .limit(limit);
            }

            return yield* db
                .select(columns)
                .from(pollVote)
                .innerJoin(telegramAccount, eq(telegramAccount.tgUserId, pollVote.tgUserId))
                .innerJoin(session, eq(session.id, pollVote.sessionId))
                .innerJoin(person, eq(person.id, telegramAccount.personId))
                .where(and(inRange, eq(pollVote.choice, VoteChoiceEnum.YES)))
                .groupBy(person.id)
                .orderBy(...order)
                .limit(limit);
        });

        return { statistics, topPlayers };
    })
}) {
    static readonly layer = Layer.effect(ParticipationService, ParticipationService.make).pipe(
        Layer.provide(ParticipationRepository.layer)
    );
}

import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { type CommunityIdType, type PersonIdType, VoteChoiceEnum } from '@rondo/contracts';
import {
    pollVote,
    session,
    importedPoll,
    telegramAccount,
    telegramPoll,
    DbService,
    attendance,
    teamMember,
    lineupEntry,
    ImportedPollKindEnum
} from '@rondo/db';
import { desc, eq, or, and, sql, asc, inArray, gt } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { hasYes } from '../util/has-yes.util.ts';

import type { PersonGameInterface } from '../interface/person-game.interface.ts';
import type { PersonPollInterface } from '../interface/person-poll.interface.ts';

const voteOf = (polls: readonly PersonPollInterface[]): PersonGameInterface['vote'] => {
    if (hasYes({ polls })) {
        return VoteChoiceEnum.YES;
    }

    if (polls.some(({ choice }) => choice === VoteChoiceEnum.NO)) {
        return VoteChoiceEnum.NO;
    }

    return isNotEmptyArray(polls) ? 'unreadable' : 'none';
};

export class ParticipationRepository extends Context.Service<ParticipationRepository>()('@rondo/core/ParticipationRepository', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const pollsFor = Effect.fn('ParticipationRepository.pollsFor')(function* (communityId: CommunityIdType, personId: PersonIdType) {
            return yield* db
                .selectDistinctOn([pollVote.pollId], {
                    pollId: pollVote.pollId,
                    source: sql<PersonPollInterface['source']>`case when ${telegramPoll.pollId} is null then 'imported' else 'bot' end`,
                    kind: sql`coalesce(${importedPoll.kind}, 'participation')`.mapWith(importedPoll.kind),
                    answers: sql<number>`coalesce(${importedPoll.answers}, jsonb_array_length(${telegramPoll.options}))::int`,
                    choice: pollVote.choice,
                    sessionId: sql<string | null>`coalesce(${importedPoll.sessionId}, ${telegramPoll.sessionId})`.mapWith(
                        importedPoll.sessionId
                    ),
                    postedOn: sql<string>`coalesce(${importedPoll.postedAt}, ${telegramPoll.createdAt})::date::text`
                })
                .from(pollVote)
                .innerJoin(telegramAccount, eq(telegramAccount.tgUserId, pollVote.tgUserId))
                .leftJoin(importedPoll, eq(importedPoll.pollId, pollVote.pollId))
                .leftJoin(telegramPoll, eq(telegramPoll.pollId, pollVote.pollId))
                .leftJoin(session, eq(session.id, telegramPoll.sessionId))
                .where(
                    and(
                        eq(telegramAccount.personId, personId),
                        or(eq(importedPoll.communityId, communityId), eq(session.communityId, communityId))
                    )
                )
                .orderBy(pollVote.pollId, desc(pollVote.votedAt));
        });

        const gamesFor = Effect.fn('ParticipationRepository.gamesFor')(function* (
            communityId: CommunityIdType,
            personId: PersonIdType,
            polls: readonly PersonPollInterface[]
        ) {
            const votedIn = polls.flatMap(({ sessionId }) => (isDefined(sessionId) ? [sessionId] : []));
            const squadPosted = sql<boolean>`(
        exists (select 1 from play.lineup_entry posted where posted.session_id = scheduling.session.id and posted.team_ordinal > 0)
        or exists (select 1 from play.team_member posted where posted.session_id = scheduling.session.id)
    )`;
            const entries = yield* db
                .select({ sessionId: lineupEntry.sessionId, entryId: lineupEntry.id, messageId: lineupEntry.messageId })
                .from(lineupEntry)
                .where(and(eq(lineupEntry.personId, personId), eq(lineupEntry.isGuest, false), gt(lineupEntry.teamOrdinal, 0)));
            const members = yield* db.select({ sessionId: teamMember.sessionId }).from(teamMember).where(eq(teamMember.personId, personId));
            const played = yield* db
                .select({ sessionId: attendance.sessionId, outcome: attendance.outcome, source: attendance.source })
                .from(attendance)
                .where(eq(attendance.personId, personId));
            const ids = [...new Set([...votedIn, ...[...entries, ...members, ...played].map(({ sessionId }) => sessionId)])];
            const games = yield* db
                .select({ sessionId: session.id, localDate: session.localDate, status: session.status, squadPosted })
                .from(session)
                .where(and(eq(session.communityId, communityId), inArray(session.id, ids)))
                .orderBy(asc(session.localDate));
            const entryBySession = new Map(entries.map(entry => [entry.sessionId, entry]));
            const inTeam = new Set(members.map(({ sessionId }) => sessionId));
            const attendanceBySession = new Map(played.map(row => [row.sessionId, row]));

            return games.map(({ sessionId, localDate, status, squadPosted: isPosted }): PersonGameInterface => {
                const ofGame = polls.filter(poll => poll.sessionId === sessionId);
                const participation = ofGame.filter(({ kind }) => kind === ImportedPollKindEnum.PARTICIPATION);
                const entry = entryBySession.get(sessionId);
                const recorded = attendanceBySession.get(sessionId);
                const absent = isPosted ? ('not_named' as const) : ('not_posted' as const);

                return {
                    sessionId,
                    localDate,
                    status,
                    polls: participation,
                    reserve: ofGame.filter(({ kind }) => kind === ImportedPollKindEnum.RESERVE),
                    vote: voteOf(participation),
                    squad: isDefined(entry) || inTeam.has(sessionId) ? 'named' : absent,
                    squadEntryId: entry?.entryId ?? null,
                    squadMessageId: entry?.messageId ?? null,
                    attendance: recorded?.outcome ?? null,
                    attendanceSource: recorded?.source ?? null
                };
            });
        });

        return { pollsFor, gamesFor };
    })
}) {
    static readonly layer = Layer.effect(ParticipationRepository, ParticipationRepository.make);
}

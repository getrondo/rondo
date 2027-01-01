import { VoteChoiceEnum } from '@rondo/contracts';
import { pollVote, telegramAccount, type DatabaseType } from '@rondo/db';
import { desc, inArray, eq } from 'drizzle-orm';

export const latestVotes = (db: DatabaseType) =>
    db
        .selectDistinctOn([pollVote.sessionId, telegramAccount.personId], {
            sessionId: pollVote.sessionId,
            personId: telegramAccount.personId,
            choice: pollVote.choice,
            votedAt: pollVote.votedAt
        })
        .from(pollVote)
        .innerJoin(telegramAccount, eq(telegramAccount.tgUserId, pollVote.tgUserId))
        .where(inArray(pollVote.choice, [VoteChoiceEnum.YES, VoteChoiceEnum.NO]))
        .orderBy(pollVote.sessionId, telegramAccount.personId, desc(pollVote.votedAt))
        .as('latest_vote');

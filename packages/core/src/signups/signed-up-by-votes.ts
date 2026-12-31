import { DbService, person } from '@rondo/db';
import { and, asc, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { latestVotes } from '../post/util/latest-votes.util.ts';

export const signedUpByVotes = Effect.fn('Core.signedUpByVotes')(function* (sessionId: string) {
    const db = yield* DbService;
    const vote = latestVotes(db);

    return yield* db
        .select({ personId: person.id, displayName: person.displayName, votedAt: vote.votedAt })
        .from(vote)
        .innerJoin(person, eq(person.id, vote.personId))
        .where(and(eq(vote.sessionId, sessionId), eq(vote.choice, 'yes')))
        .orderBy(asc(vote.votedAt));
});

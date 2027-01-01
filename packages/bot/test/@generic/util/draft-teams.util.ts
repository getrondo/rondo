import { TeamDraftService } from '@rondo/core';
import { DbService, person } from '@rondo/db';
import * as Effect from 'effect/Effect';

import type { SessionIdType, PersonIdType } from '@rondo/contracts';

export const draftTeams = Effect.fn('test.draftTeams')(function* (sessionId: SessionIdType) {
    const teamDraftService = yield* TeamDraftService;
    const db = yield* DbService;
    const row = yield* teamDraftService.load(sessionId).pipe(
        Effect.flatMap(found => Effect.fromOption(found)),
        Effect.orDie
    );
    const names = yield* db.select({ id: person.id, name: person.displayName }).from(person);
    const nameOf = (personId: PersonIdType) => names.find(entry => entry.id === personId)?.name ?? personId;

    return {
        row,
        teams: row.state.teams.map(members => members.map(personId => nameOf(personId))),
        pending: row.state.pending.map(personId => nameOf(personId))
    };
});

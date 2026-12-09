import * as Effect from 'effect/Effect';

import { markedNoShows } from '../signups/roster.service';
import { rosterOf } from '../signups/signup.service';
import { unsignedSquad } from '../teams/team-inputs';

import type { ExpectedPayer } from './payment.model';

export const expectedPayersOf = Effect.fn('Core.expectedPayersOf')(function* (sessionId: string) {
    const voted = (yield* rosterOf(sessionId)).filter(entry => entry.status === 'in');
    const squad = yield* unsignedSquad(sessionId);
    const noShows = yield* markedNoShows(sessionId);
    const everyone: readonly ExpectedPayer[] = [...voted, ...squad].map(entry => ({
        personId: entry.personId,
        displayName: entry.displayName,
        role: entry.role,
        isGuest: entry.isGuest,
        hostId: entry.hostId
    }));

    return everyone.filter(
        (payer, index) => !noShows.has(payer.personId) && everyone.findIndex(other => other.personId === payer.personId) === index
    );
});

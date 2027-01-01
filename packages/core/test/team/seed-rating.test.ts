import { expect, layer } from '@effect/vitest';
import { requiredId, testId } from '@rondo/contracts/testing';
import { DbService, rating, RatingModelEnum } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { SessionService } from '../../src/session/service/session.service.ts';
import { TeamPreferenceService } from '../../src/team/service/team-preference.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { playedGame } from '../@generic/util/played-game.util.ts';

layer(CoreTestLayer, { timeout: 60_000 })('seed rating', it => {
    it.effect('keeps the learned rating and rolls back the seed if the audit actor is missing', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const preferences = yield* TeamPreferenceService;
            const { communityId, people } = yield* playedGame('seed-rollback', 1, 84_500);
            const personId = requiredId(people[0]);
            const activityId = yield* sessions.footballActivity(communityId);
            const learned = { model: RatingModelEnum.OPENSKILL_PL, mu: 7, sigma: 1 };
            yield* db.insert(rating).values({ ...learned, personId, activityId });
            const failure = yield* preferences
                .setSeedRating({ communityId, personId, level: 4, actorPersonId: testId.person('00000000-0000-4000-8000-000000000001') })
                .pipe(Effect.flip);
            const stored = yield* db.select().from(rating).where(eq(rating.personId, personId));

            expect(failure._tag).toBe('EffectDrizzleQueryError');
            expect(stored).toMatchObject([learned]);
        })
    );
});

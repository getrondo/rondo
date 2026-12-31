import * as Effect from 'effect/Effect';

import { SessionService } from '../../session/service/session.service.ts';

import { seedCommunity } from './seed-community.util.ts';
import { seedConfig } from './seed-config.util.ts';

export const seedGame = Effect.fn('Testing.seedGame')(function* (slug: string, capacityMax: number | null = null) {
    const sessionService = yield* SessionService;

    const { communityId } = yield* seedCommunity(seedConfig(slug));
    const sessionId = yield* sessionService.create({
        communityId,
        timezone: 'Europe/Vienna',
        localDate: '2026-12-04',
        localTime: '19:30',
        venueId: null,
        capacityMax,
        title: null,
        actorPersonId: null
    });

    return { communityId, sessionId };
});

import { expect, layer } from '@effect/vitest';
import { DbService, community } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { TeamInputService } from '../../src/team/service/team-input.service.ts';
import { CoreTestLayer, seedGame } from '../../src/testing.ts';

layer(CoreTestLayer, { timeout: 60_000 })('team input settings', it => {
    it.effect('defaults missing and malformed settings and reports only the malformed section', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const inputs = yield* TeamInputService;
            const { communityId, sessionId } = yield* seedGame('team-settings');
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const load = inputs.load(communityId, sessionId).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const defaults = { leadMinutes: 60, showHandles: false };
            yield* db.update(community).set({ settings: {} }).where(eq(community.id, communityId));
            const missing = yield* load;
            expect(missing.settings).toEqual(defaults);
            expect(logs).toEqual([]);
            yield* db
                .update(community)
                .set({ settings: { teams: { showHandles: 'private value' } } })
                .where(eq(community.id, communityId));
            const broken = yield* load;
            expect(broken.settings).toEqual(defaults);
            expect(logs.flat()).toEqual(['community_teams_invalid']);
        })
    );
});

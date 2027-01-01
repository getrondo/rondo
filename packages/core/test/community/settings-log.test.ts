import { expect, layer } from '@effect/vitest';
import { community, DbService } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';
import * as Option from 'effect/Option';

import { CommunityService } from '../../src/community/service/community.service.ts';
import { GroupSettingsService } from '../../src/community/service/group-settings.service.ts';
import { CoreTestLayer, seedCommunity, seedConfig } from '../../src/testing.ts';

layer(CoreTestLayer, { timeout: 60_000 })('community setting diagnostics', it => {
    it.effect('logs only a fixed reason for an unreadable section and stays silent for absent sections', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const communities = yield* CommunityService;
            const groups = yield* GroupSettingsService;
            const { communityId } = yield* seedCommunity(seedConfig('bad-sections'));
            const messages: unknown[] = [];
            const logger = Logger.make(({ message }) => messages.push(message));

            yield* Effect.gen(function* () {
                yield* db.update(community).set({ settings: {} }).where(eq(community.id, communityId));
                yield* communities.profile(communityId);
                yield* groups.knownChatsOf(communityId);
                expect(messages).toEqual([]);

                const settings = { ingest: 'synthetic-private-value', groups: { chats: 'synthetic-chat' } };
                yield* db.update(community).set({ settings }).where(eq(community.id, communityId));
                const profile = yield* communities.profile(communityId);
                const chats = yield* groups.knownChatsOf(communityId);
                expect(profile.pipe(Option.map(entry => entry.config))).toEqual(Option.some(Option.none()));
                expect(chats).toEqual([]);
                expect(messages.flat()).toEqual(['community_ingest_invalid', { communityId }, 'community_groups_invalid', { communityId }]);
            }).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
        })
    );
});

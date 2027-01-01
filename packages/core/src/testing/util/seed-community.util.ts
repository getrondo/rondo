import { teamColor, venue, community, requireStored, DbService } from '@rondo/db';
import * as Effect from 'effect/Effect';

import type { CommunitySettingsSchema } from '@rondo/contracts';

export const seedCommunity = Effect.fn('Testing.seedCommunity')(function* (
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
) {
    const db = yield* DbService;
    const [row] = yield* db
        .insert(community)
        .values({ slug: config.slug, name: config.name, timezone: config.timeZone, settings: { ingest: config } })
        .returning({ id: community.id });
    const communityId = yield* requireStored(row?.id);
    const venues = yield* db
        .insert(venue)
        .values(config.venues.map(entry => ({ communityId, name: entry.name, kind: entry.kind })))
        .returning({ id: venue.id, name: venue.name });
    yield* db.insert(teamColor).values(config.teamColors.map(color => ({ communityId, name: color.name, emoji: color.emoji })));

    return { communityId, venueIdByName: new Map(venues.map(entry => [entry.name, entry.id])) };
});

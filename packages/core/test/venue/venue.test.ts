import { expect, layer } from '@effect/vitest';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, session, venue } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { IngestService } from '../../src/ingest/service/ingest.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';
import { VenueService } from '../../src/venue/service/venue.service.ts';

const sentAt = new Date('2026-05-03T18:00:00Z');

layer(CoreTestLayer, { timeout: 60_000 })('venue changes', it => {
    it.effect('creates, completes and renames venues, and recognizes them in later polls', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const telegramAccountService = yield* TelegramAccountService;

            const venueService = yield* VenueService;

            const db = yield* DbService;
            const config = seedConfig('venues-fc');
            const { communityId, venueIdByName } = yield* seedCommunity(config);
            const actorPersonId = yield* telegramAccountService.upsert({ id: 502n, firstName: 'Org' });
            const pin = { communityId, actorPersonId, title: 'Donau  Platz', address: 'Uferweg 1', lat: 48.2, lng: 16.4 };
            const pinned = yield* venueService.learnPin(pin);
            const same = yield* venueService.learnPin({ ...pin, title: 'donau  platz', address: 'Uferweg 2', lat: 1 });
            const parkId = requiredId(venueIdByName.get('Park Field'));
            yield* venueService.update({ communityId, actorPersonId, venueId: parkId, patch: { name: 'City Park', alias: 'Grün' } });
            const duplicate = yield* Effect.flip(venueService.create({ communityId, actorPersonId, name: 'PARK FIELD' }));
            const poll = (messageId: number, question: string) =>
                ingestService.groupMessage(communityId, config, {
                    chatId: -102n,
                    isMain: true,
                    messageId,
                    sentAt,
                    senderPersonId: actorPersonId,
                    senderTgUserId: 502n,
                    senderName: 'Org',
                    isTrusted: true,
                    poll: { question, answers: ['+', '-'] }
                });
            yield* poll(1, 'Понедельник, 4 мая, 19.00 Donau Platz. 18 чел');
            yield* poll(2, 'Вторник, 5 мая, 19.00 grün. 18 чел');
            yield* poll(3, 'Среда, 6 мая, 19.00 парк. 18 чел');
            const unknown = yield* poll(4, 'Четверг, 7 мая, 19.00 Stadlau. 18 чел');
            const games = yield* db
                .select({ venueId: session.venueId })
                .from(session)
                .where(eq(session.communityId, communityId))
                .orderBy(session.localDate);
            const [stored] = yield* db.select().from(venue).where(eq(venue.id, pinned));

            expect(same).toBe(pinned);
            expect(stored).toMatchObject({ name: 'Donau Platz', address: 'Uferweg 1', lat: 48.2 });
            expect(duplicate).toMatchObject({ failure: { code: 'venue_exists' } });
            expect(games.map(game => game.venueId)).toEqual([pinned, parkId, parkId, null]);
            expect(unknown.unknownPlace?.text).toContain('Stadlau');
        })
    );
});

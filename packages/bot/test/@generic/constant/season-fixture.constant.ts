import { isDefined } from '@rnw-community/shared';
import { type VenueIdType, type CommunityIdType, ChatPurposeEnum, SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { AccessService, TelegramAccountService, SessionService, addDays } from '@rondo/core';
import { seedCommunity, seedConfig, linkGroup } from '@rondo/core/testing';
import { DbService, session, messageRef, MessagePurposeEnum } from '@rondo/db';
import { eq, and, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { testClock } from './test-clock.constant.ts';

const grantOrganizer = Effect.fn('test.grantOrganizer')(function* (communityId: CommunityIdType, tgUserId: number) {
    const accessService = yield* AccessService;

    const telegramAccountService = yield* TelegramAccountService;

    const personId = yield* telegramAccountService.upsert({ id: BigInt(tgUserId), firstName: `Admin ${tgUserId}` });
    yield* accessService.grant({ communityId, personId, grantedBy: null });

    return personId;
});

const weeks = [1, 2, 3, 4, 5, 6, 7, 8];

const seedSeason = Effect.fn('test.seedSeason')(function* (
    slug: string,
    options: { readonly groupChatId: number | null; readonly adminId: number }
) {
    const sessionService = yield* SessionService;

    const db = yield* DbService;
    const { communityId, venueIdByName } = yield* seedCommunity(seedConfig(slug));
    const north = venueIdByName.get('North Arena') ?? null;
    const park = venueIdByName.get('Park Field') ?? null;
    const base = { communityId, timezone: 'Europe/Vienna', title: null, actorPersonId: null };
    const played = [
        ...weeks.map(week => ({ localDate: addDays('2026-11-20', -7 * (week - 1)), localTime: '19:00', venueId: north, capacityMax: 22 })),
        ...weeks.map(week => ({ localDate: addDays('2026-11-23', -7 * (week - 1)), localTime: '18:30', venueId: park, capacityMax: 18 })),
        { localDate: '2026-11-24', localTime: '20:00', venueId: null, capacityMax: null },
        { localDate: '2026-11-17', localTime: '20:00', venueId: null, capacityMax: null }
    ];

    for (const game of played) {
        const sessionId = yield* sessionService.create({ ...base, ...game, fieldsPlanned: 1 });
        yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
    }

    yield* grantOrganizer(communityId, options.adminId);

    if (isDefined(options.groupChatId)) {
        yield* linkGroup(communityId, { chatId: options.groupChatId, title: 'Games' }, options.adminId);
    }

    yield* testClock.setNow(testClock.thursdayMorning);

    return { communityId, north: requiredId(north), park: requiredId(park) };
});

const gamesOn = Effect.fn('test.gamesOn')(function* (communityId: CommunityIdType, localDate: string) {
    const db = yield* DbService;

    return yield* db
        .select()
        .from(session)
        .where(and(eq(session.communityId, communityId), eq(session.localDate, localDate)));
});

const seedSecondGroup = Effect.fn('test.seedSecondGroup')(function* (
    communityId: CommunityIdType,
    chats: { readonly main: number; readonly second: number; readonly venueId: VenueIdType }
) {
    const sessionService = yield* SessionService;

    const db = yield* DbService;
    yield* linkGroup(communityId, { chatId: chats.second, title: 'Second', purpose: ChatPurposeEnum.OTHER });
    const base = { communityId, timezone: 'Europe/Vienna', title: null, actorPersonId: null, fieldsPlanned: 1 };
    const wednesdays = [1, 2, 3, 4].map(week => addDays('2026-11-25', -7 * week));
    let messageId = 70_000;

    for (const localDate of wednesdays) {
        const sessionId = yield* sessionService.create({ ...base, localDate, localTime: '20:00', venueId: chats.venueId, capacityMax: 16 });
        yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
        messageId += 1;
        yield* db.insert(messageRef).values({
            chatId: BigInt(chats.second),
            messageId,
            purpose: MessagePurposeEnum.POLL,
            entityType: 'session',
            entityId: sessionId
        });
    }

    const fridays = yield* db
        .select({ id: session.id })
        .from(session)
        .where(and(eq(session.communityId, communityId), inArray(session.localDate, ['2026-11-20', '2026-11-13'])));

    for (const friday of fridays) {
        for (const chatId of [chats.main, chats.second]) {
            messageId += 1;
            yield* db.insert(messageRef).values({
                chatId: BigInt(chatId),
                messageId,
                purpose: MessagePurposeEnum.POLL,
                entityType: 'session',
                entityId: friday.id
            });
        }
    }
});

export const seasonFixture = { grantOrganizer, seedSeason, gamesOn, seedSecondGroup };

import { type ActionSchema, MembershipStatusEnum } from '@rondo/contracts';
import { DbService, pendingAction } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { AccessService } from '../../../src/community/service/access.service.ts';
import { TelegramAccountService } from '../../../src/person/service/telegram-account.service.ts';
import { SessionService } from '../../../src/session/service/session.service.ts';
import { linkGroup, seedCommunity, seedConfig, proposeAs } from '../../../src/testing.ts';

const createdAt = new Date('2026-12-01T09:59:00Z');
const expiresAt = new Date('2026-12-01T10:30:00Z');

export const helped = Effect.fn('test.helped')(function* (slug: string, chatId: number, helper: number) {
    const db = yield* DbService;
    const accessService = yield* AccessService;
    const telegramAccountService = yield* TelegramAccountService;
    const sessionService = yield* SessionService;
    const { communityId } = yield* seedCommunity(seedConfig(slug));
    yield* linkGroup(communityId, { chatId });
    const personId = yield* telegramAccountService.syncMember(
        communityId,
        { id: BigInt(helper), firstName: 'Helper' },
        MembershipStatusEnum.ACTIVE
    );
    yield* accessService.grant({ communityId, personId, grantedBy: null });
    const sessionId = yield* sessionService.create({
        communityId,
        timezone: 'Europe/Vienna',
        localDate: '2026-12-04',
        localTime: '19:00',
        venueId: null,
        capacityMax: 10,
        title: null,
        actorPersonId: null
    });

    return {
        communityId,
        sessionId,
        ask: (action: typeof ActionSchema.Type) =>
            Effect.gen(function* () {
                const actionId = yield* proposeAs(communityId, BigInt(helper), action);
                // The time of the test is not the time of the database
                yield* db.update(pendingAction).set({ createdAt, expiresAt }).where(eq(pendingAction.id, actionId));

                return actionId;
            })
    };
});

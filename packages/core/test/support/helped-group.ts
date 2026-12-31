import { DbService, pendingAction } from '@rondo/db';
import { makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { AccessService } from '../../src/community/service/access.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { linkGroup } from '../../src/testing/util/link-group.util.ts';
import { proposeAs } from '../../src/testing/util/propose-as.util.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';
import { decideAs } from '../@generic/util/decide-as.util.ts';

import type { ActionSchema } from '@rondo/contracts';

export const decide = (actionId: string, tgUserId: bigint, now = new Date('2026-12-01T10:00:00Z')) => decideAs(actionId, tgUserId, now);

export const helped = Effect.fn('test.helped')(function* (slug: string, chatId: number, helper: number) {
    const accessService = yield* AccessService;

    const telegramAccountService = yield* TelegramAccountService;

    const sessionService = yield* SessionService;

    const { communityId } = yield* seedCommunity(seedConfig(slug));
    yield* linkGroup(communityId, { chatId });
    const personId = yield* telegramAccountService.syncMember(communityId, { id: BigInt(helper), firstName: 'Helper' }, 'active');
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
                const db = yield* DbService;
                const actionId = yield* proposeAs(communityId, BigInt(helper), action);
                // The time of the test is not the time of the database
                yield* db
                    .update(pendingAction)
                    .set({ createdAt: new Date('2026-12-01T09:59:00Z'), expiresAt: new Date('2026-12-01T10:30:00Z') })
                    .where(eq(pendingAction.id, actionId));

                return actionId;
            })
    };
});

export const actionRow = Effect.fn('test.actionRow')(function* (actionId: string) {
    const db = yield* DbService;
    const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

    return row;
});

export const helpedGroup = recordingTest(() => {
    const recorder = makeRecorder();
    const sentTo = (chatId: number, method: string) =>
        recorder.calls.filter(call => call.payload.chat_id === chatId && call.method === method).length;

    const untilSent = Effect.fn('test.untilSent')(function* (chatId: number, method: string) {
        while (sentTo(chatId, method) === 0) {
            yield* Effect.promise(
                async () =>
                    await new Promise<void>(resolve => {
                        setImmediate(resolve);
                    })
            );
        }
    });

    return { recorder, sentTo, untilSent };
});

import { PollChoiceEnum } from '@rondo/contracts';
import { SessionService, addDays } from '@rondo/core';
import { DbService, telegramPoll } from '@rondo/db';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import type { seasonFixture } from '../constant/season-fixture.constant.ts';

export const nextPoll = Effect.fn('Test.nextPoll')(function* (
    game: Pick<Effect.Success<ReturnType<typeof seasonFixture.seedSeason>>, 'communityId' | 'north'> & { readonly localTime?: string },
    id: number,
    weeks: number
) {
    const db = yield* DbService;
    const sessions = yield* SessionService;
    const sessionId = yield* sessions.create({
        communityId: game.communityId,
        localDate: addDays('2026-11-27', weeks * 7),
        localTime: game.localTime ?? '19:00',
        venueId: game.north,
        capacityMax: 10,
        timezone: 'Europe/Vienna',
        title: null,
        actorPersonId: null
    });
    yield* db.insert(telegramPoll).values({
        sessionId,
        pollId: sessionId,
        chatId: BigInt(-id),
        messageId: weeks + 100,
        createdAt: yield* DateTime.nowAsDate,
        options: [PollChoiceEnum.IN, PollChoiceEnum.OUT]
    });
    return sessionId;
});

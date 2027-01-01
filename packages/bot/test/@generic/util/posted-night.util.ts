import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { runTeamsTick } from '../../../src/update/task/run-teams-tick.task.ts';
import { testClock } from '../constant/test-clock.constant.ts';

import { adminNumbered } from './admin-numbered.util.ts';
import { conversation } from './conversation.util.ts';
import { gameGroup } from './game-group.util.ts';
import { matchNight } from './match-night.util.ts';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

// A started game whose post the approver has allowed
export const postedNight = Effect.fn('test.postedNight')(function* (
    recorder: TelegramRecorderInterface,
    slug: string,
    { adminId, teams }: { readonly adminId: number; readonly teams: number }
) {
    const groupChatId = -adminId * 10;
    const game = yield* matchNight(slug, { adminId, groupChatId, teams });
    const admin = conversation(recorder, adminNumbered(adminId));
    yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 90 * 60_000)));
    yield* admin.tap('✅ Надіслати в «Games»');

    return { ...game, admin, group: gameGroup(recorder, groupChatId), playerNumbered: (index: number) => adminId * 100 + index };
});

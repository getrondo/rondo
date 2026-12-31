import * as Effect from 'effect/Effect';

import { runTeamsTick } from '../../src/jobs/teams.job';

import { conversation } from './conversation';
import { gameGroup } from './game-group';
import { kickOff, matchNight } from './match-night';
import { adminNumbered } from './test-layer';

import type { TelegramRecorder } from '@rondo/telegram/testing/recording-telegram.layer';

// A started game whose post the approver has allowed
export const postedNight = Effect.fn('test.postedNight')(function* (
    recorder: TelegramRecorder,
    slug: string,
    { adminId, teams }: { readonly adminId: number; readonly teams: number }
) {
    const groupChatId = -adminId * 10;
    const game = yield* matchNight(slug, { adminId, groupChatId, teams });
    const admin = conversation(recorder, adminNumbered(adminId));
    yield* runTeamsTick(new Date(kickOff));
    yield* admin.tap('✅ Надіслати в «Games»');

    return { ...game, admin, group: gameGroup(recorder, groupChatId), playerNumbered: (index: number) => adminId * 100 + index };
});

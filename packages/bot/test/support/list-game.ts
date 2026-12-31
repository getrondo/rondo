import { messageRef } from '@rondo/db/schema/platform.schema';
import { Db } from '@rondo/db/service/db.service';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { conversation, deliver, lastPollId } from './conversation';
import { advanceNow } from './fixed-clock';
import { gameGroup } from './game-group';
import { gamesOn, seedSeason } from './season';
import { adminNumbered } from './test-layer';

import type { TelegramRecorder } from '@rondo/telegram/testing/recording-telegram.layer';

export const listGame = Effect.fn('Test.listGame')(function* (recorder: TelegramRecorder, adminId: number, places: number) {
    const db = yield* Db;
    const chatId = -adminId;
    const { communityId } = yield* seedSeason(`list-${adminId}`, { groupChatId: chatId, adminId });
    const admin = conversation(recorder, adminNumbered(adminId));
    yield* admin.type('/newgame');
    yield* admin.tap('Макс. 22');
    yield* admin.type(String(places));
    yield* admin.tap('✅ Надіслати');
    const [game] = yield* gamesOn(communityId, '2026-11-27');
    const sessionId = game?.id ?? '';
    const refs = yield* db.select().from(messageRef).where(eq(messageRef.entityId, sessionId));
    const pollId = lastPollId(recorder, chatId);
    const vote = (index: number, firstName: string, optionIds = [0], elapsed = 3000) =>
        advanceNow(elapsed).pipe(
            Effect.andThen(
                deliver({
                    poll_answer: {
                        poll_id: pollId,
                        user: { id: adminId * 100 + index, first_name: firstName, is_bot: false },
                        option_ids: optionIds,
                        option_persistent_ids: []
                    }
                })
            )
        );

    return { admin, chatId, sessionId, communityId, refs, vote, group: gameGroup(recorder, chatId) };
});

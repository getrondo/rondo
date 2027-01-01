import { requiredId } from '@rondo/contracts/testing';
import { DbService, messageRef } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { recorded } from '../constant/recorded.constant.ts';
import { seasonFixture } from '../constant/season-fixture.constant.ts';
import { testClock } from '../constant/test-clock.constant.ts';

import { adminNumbered } from './admin-numbered.util.ts';
import { conversation } from './conversation.util.ts';
import { deliver } from './deliver.util.ts';
import { gameGroup } from './game-group.util.ts';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

export const listGame = Effect.fn('Test.listGame')(function* (recorder: TelegramRecorderInterface, adminId: number, places: number) {
    const db = yield* DbService;
    const chatId = -adminId;
    const { communityId } = yield* seasonFixture.seedSeason(`list-${adminId}`, { groupChatId: chatId, adminId });
    const admin = conversation(recorder, adminNumbered(adminId));
    yield* admin.type('/newgame');
    yield* admin.tap('Макс. 22');
    yield* admin.type(String(places));
    yield* admin.tap('✅ Надіслати');
    const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
    const sessionId = requiredId(game?.id);
    const refs = yield* db.select().from(messageRef).where(eq(messageRef.entityId, sessionId));
    const pollId = recorded.lastPollId(recorder, chatId);
    const vote = (
        index: number,
        firstName: string,
        { optionIds = [0], elapsed = 3000 }: { readonly optionIds?: number[]; readonly elapsed?: number } = {}
    ) =>
        testClock.advanceNow(elapsed).pipe(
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

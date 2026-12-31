import { isNotEmptyArray } from '@rnw-community/shared';
import { requireSession } from '@rondo/core/sessions/session.service';
import { storedTeams } from '@rondo/core/teams/lineup-of-draft';
import { addMillis } from '@rondo/core/utils/add-millis.util';
import { telegramChat } from '@rondo/db/schema/org.schema';
import { gamePost } from '@rondo/db/schema/play.schema';
import { session } from '@rondo/db/schema/scheduling.schema';
import { Db } from '@rondo/db/service/db.service';
import { and, eq, gt, inArray, isNotNull, isNull, lte } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { tellApprover } from '../menu/groups/tell';
import { postTargetOf, refreshPost } from '../menu/record/deliver-post';
import { postScreenIn } from '../menu/record/record.screens';

const askForMs = 6 * 60 * 60_000;

const offerPost = Effect.fn('Bot.offerPost')(function* (game: { readonly id: string; readonly communityId: string }) {
    const db = yield* Db;
    const target = yield* postTargetOf(game.communityId, game.id).pipe(Effect.option);

    if (Option.isNone(target) || (yield* storedTeams(game.id)).length < 2) {
        return;
    }

    const asked = yield* db.insert(gamePost).values({ sessionId: game.id }).onConflictDoNothing().returning();

    if (isNotEmptyArray(asked)) {
        const shown = yield* requireSession(game.communityId, game.id);
        yield* tellApprover(game.communityId, locale => postScreenIn({ locale }, shown, target.value, 'none'));
    }
});

// Asks the approver once per game, and repairs a post whose last edit did not reach Telegram
export const keepPosts = Effect.fn('Bot.keepPosts')(function* (now: Date) {
    const db = yield* Db;
    const started = yield* db
        .select({ id: session.id, communityId: session.communityId })
        .from(session)
        .leftJoin(gamePost, eq(gamePost.sessionId, session.id))
        .where(
            and(
                isNull(gamePost.sessionId),
                inArray(session.status, ['open', 'full', 'locked', 'played']),
                gt(session.startsAt, addMillis(now, -askForMs)),
                lte(session.startsAt, now)
            )
        )
        .limit(50);
    const outdated = yield* db
        .select({ sessionId: gamePost.sessionId })
        .from(gamePost)
        // A group that is switched off waits until it is on again
        .innerJoin(telegramChat, and(eq(telegramChat.chatId, gamePost.chatId), eq(telegramChat.isPosting, true)))
        // However old the game is, because an erased player may stand on any post
        .where(and(eq(gamePost.status, 'sent'), isNotNull(gamePost.messageId), isNull(gamePost.shown)))
        .orderBy(gamePost.updatedAt)
        .limit(20);

    for (const game of started) {
        yield* offerPost(game);
    }

    for (const { sessionId } of outdated) {
        yield* refreshPost(sessionId).pipe(
            Effect.catchTag('ActionFailedError', error => Effect.logWarning('[record] post not repaired', error.failure))
        );
    }
});

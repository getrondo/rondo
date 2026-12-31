import { isDefined } from '@rnw-community/shared';
import { groupLocaleOf, linkedChatsOf, mainGroupOf } from '@rondo/core/community/community.repository';
import { ActionFailedError } from '@rondo/core/error/action-failed.error';
import { loadGame, type GameView } from '@rondo/core/record/game-record.service';
import { audienceOf } from '@rondo/core/signups/audience';
import { writeToChat } from '@rondo/core/telegram/write-to-chat';
import { addMillis } from '@rondo/core/utils/add-millis.util';
import { gamePost } from '@rondo/db/schema/play.schema';
import { Db } from '@rondo/db/service/db.service';
import { withCommunityLock } from '@rondo/db/service/with-community-lock';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { boardLinkOf } from '../../board/board-links';
import { digestOf } from '../../utils/digest-of.util';

import { recordPost } from './record-post';

// Longer than a request may run, so a claim this old was cut off and its result is unknown
const claimMs = 65_000;
const mostEdits = 3;
const notModified = /message is not modified/iu;
const notFound = /message to edit not found/iu;

export type PostState = 'none' | 'busy' | 'sent' | 'uncertain';

export const postRowOf = Effect.fn('Bot.postRowOf')(function* (sessionId: string) {
    const db = yield* Db;
    const [row] = yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId));

    return row;
});

export const postStateOf = (row: typeof gamePost.$inferSelect | undefined, now: Date): PostState => {
    if (row?.status === 'claimed') {
        return row.updatedAt > addMillis(now, -claimMs) ? 'busy' : 'uncertain';
    }

    return row?.status === 'sent' || row?.status === 'uncertain' ? row.status : 'none';
};

// The group that has the post or may have it, else the one that got the poll of this game, otherwise the main one
export const postTargetOf = Effect.fn('Bot.postTargetOf')(function* (communityId: string, sessionId: string) {
    const linked = yield* linkedChatsOf(communityId);
    const row = yield* postRowOf(sessionId);
    const holder = row?.status === 'refused' ? null : linked.find(({ chatId }) => chatId === row?.chatId);

    if (isDefined(row) && isDefined(holder)) {
        return { ...holder, topicId: row.topicId };
    }

    const chats = linked.filter(({ isPosting }) => isPosting);
    const polled = yield* audienceOf(sessionId);
    const audience = new Set(polled.map(({ chatId }) => chatId));
    const main = yield* mainGroupOf(communityId);
    const own = chats.find(({ chatId }) => audience.has(chatId));
    const target = own ?? chats.find(({ chatId }) => Option.exists(main, group => group.chatId === chatId));

    return isDefined(target) ? target : yield* ActionFailedError.make({ failure: { code: 'no_group' } });
});

const contentOf = Effect.fn('Bot.recordPostOf')(function* (view: GameView) {
    const locale = yield* groupLocaleOf(view.game.communityId);
    const boardLink = yield* boardLinkOf(view.game.id);
    const content = recordPost(locale, view, boardLink);

    return { content, mark: digestOf(content) };
});

// The post counts as up to date only once Telegram took an edit that still says what the record says
const confirmPost = Effect.fn('Bot.confirmPost')(function* ({ id: sessionId, communityId }: GameView['game'], mark: string) {
    const db = yield* Db;

    return yield* withCommunityLock(
        { id: communityId },
        Effect.gen(function* () {
            const view = yield* loadGame(sessionId);
            const newest = yield* contentOf(view);
            const isCurrent = newest.mark === mark;
            yield* db
                .update(gamePost)
                .set({ shown: isCurrent ? mark : null })
                .where(eq(gamePost.sessionId, sessionId));

            return isCurrent;
        })
    );
});

const editOnce = Effect.fn('Bot.editPostOnce')(function* (sessionId: string) {
    const db = yield* Db;
    const row = yield* postRowOf(sessionId);

    if (!isDefined(row?.chatId) || !isDefined(row.messageId)) {
        return true;
    }

    const view = yield* loadGame(sessionId);
    const { content, mark } = yield* contentOf(view);

    if (row.shown === mark) {
        return true;
    }

    const refused = yield* writeToChat({
        target: { chatId: row.chatId, topicId: row.topicId },
        approval: { _tag: 'game_post', sessionId },
        content: { _tag: 'game_post', ...content, messageId: row.messageId }
    }).pipe(
        Effect.as(null),
        Effect.catchTag('TelegramApiError', ({ description }) => Effect.succeed(notModified.test(description) ? null : description))
    );

    if (!isDefined(refused)) {
        return yield* confirmPost(view.game, mark);
    }

    // Somebody deleted the post, so the approver may send a new one
    const gone = notFound.test(refused) ? { messageId: null, status: 'refused' as const } : {};
    yield* db
        .update(gamePost)
        .set({ ...gone, shown: null })
        .where(and(eq(gamePost.sessionId, sessionId), eq(gamePost.messageId, row.messageId)));
    yield* Effect.logWarning('[record] post not updated', refused);

    return true;
});

// Two edits can reach Telegram in the wrong order. Whoever sees that the record moved on sends it again
export const refreshPost = Effect.fn('Bot.refreshPost')(function* (sessionId: string) {
    for (let attempt = 0; attempt < mostEdits; attempt += 1) {
        if (yield* editOnce(sessionId)) {
            return;
        }
    }
});

// Telegram did not say whether the post arrived. A tap on it does
export const adoptPost = Effect.fn('Bot.adoptPost')(function* (sessionId: string, chatId: bigint, messageId: number) {
    const db = yield* Db;
    yield* db
        .update(gamePost)
        .set({ status: 'sent', messageId, shown: null })
        .where(
            and(
                eq(gamePost.sessionId, sessionId),
                eq(gamePost.chatId, chatId),
                isNull(gamePost.messageId),
                inArray(gamePost.status, ['uncertain', 'claimed'])
            )
        );
});

export type PostTarget = Effect.Success<ReturnType<typeof postTargetOf>>;

const claimPost = Effect.fn('Bot.claimPost')(function* (
    sessionId: string,
    { target, isAgain, now }: { readonly target: PostTarget; readonly isAgain: boolean; readonly now: Date }
) {
    const db = yield* Db;
    const row = yield* postRowOf(sessionId);
    const state = postStateOf(row, now);

    if (state === 'sent' || state === 'busy' || (state === 'uncertain' && !isAgain)) {
        return { state, isClaimed: false };
    }

    const claim = {
        status: 'claimed' as const,
        chatId: target.chatId,
        topicId: target.topicId,
        messageId: null,
        shown: null,
        updatedAt: now
    };
    yield* db
        .insert(gamePost)
        .values({ ...claim, sessionId })
        .onConflictDoUpdate({ target: gamePost.sessionId, set: claim });

    return { state, isClaimed: true };
});

export const publishPost = Effect.fn('Bot.publishPost')(function* (input: {
    readonly sessionId: string;
    // The group the approver saw on the button
    readonly target: PostTarget;
    readonly tgUserId: bigint;
    readonly isAgain: boolean;
    readonly now: Date;
}) {
    const db = yield* Db;
    const { sessionId, target } = input;
    const view = yield* loadGame(sessionId);
    const { state, isClaimed } = yield* withCommunityLock({ id: view.game.communityId }, claimPost(sessionId, input));

    if (!isClaimed) {
        return state;
    }

    const { content, mark } = yield* contentOf(view);
    const isThis = eq(gamePost.sessionId, sessionId);
    // A tap on the post may have proved meanwhile that it arrived
    const saveFailure = (status: 'uncertain' | 'refused') =>
        db
            .update(gamePost)
            .set({ status })
            .where(and(isThis, isNull(gamePost.messageId)));
    const outcome = yield* writeToChat({
        target,
        approval: { _tag: 'approver', tgUserId: input.tgUserId },
        content: { _tag: 'game_post', ...content, messageId: null }
    }).pipe(
        Effect.tap(({ messageId }) => db.update(gamePost).set({ status: 'sent', messageId }).where(isThis)),
        Effect.as<PostState>('sent'),
        Effect.catchTag('TelegramApiError', error =>
            error.isUncertain
                ? saveFailure('uncertain').pipe(
                      Effect.andThen(postRowOf(sessionId)),
                      Effect.map(row => postStateOf(row, input.now))
                  )
                : saveFailure('refused').pipe(Effect.andThen(Effect.fail(error)))
        ),
        Effect.tapErrorTag('ActionFailedError', () => saveFailure('refused'))
    );

    if (outcome === 'sent' && !(yield* confirmPost(view.game, mark))) {
        yield* refreshPost(sessionId);
    }

    return outcome;
});

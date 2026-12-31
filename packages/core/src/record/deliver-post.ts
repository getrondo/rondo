import { isDefined } from '@rnw-community/shared';
import { messageRef } from '@rondo/db/schema/platform.schema';
import { gamePost } from '@rondo/db/schema/play.schema';
import { Db } from '@rondo/db/service/db.service';
import { withCommunityLock } from '@rondo/db/service/with-community-lock';
import { and, eq, inArray, isNull, lte, or } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { requestLeaseMs } from '../@generic/constant/request-lease-ms.constant';
import { writeToChat, type Approval } from '../telegram/write-to-chat';
import { addMillis } from '../utils/add-millis.util';
import { digestOf } from '../utils/digest-of.util';

import { ChangedLists } from './mark-post-stale';

import type { ChatButton } from '../interface/chat-button.interface';
import type { GroupTarget } from '../interface/group-target.interface';

type Kind = (typeof gamePost.$inferSelect)['kind'];

interface Rendered {
    readonly communityId: string;
    readonly content: { readonly html: string; readonly keyboard: readonly (readonly ChatButton[])[] };
    readonly refreshAt: Date | null;
}

const postKey = (sessionId: string, kind: Kind) => and(eq(gamePost.sessionId, sessionId), eq(gamePost.kind, kind));

const mostEdits = 10;
// Somebody may wait for the answer to a tap
const refreshMs = 10_000;
const notModified = /message is not modified/iu;
const notFound = /message to edit not found/iu;

export type PostState = 'none' | 'busy' | 'sent' | 'uncertain';

export const postRowOf = Effect.fn('Core.postRowOf')(function* (sessionId: string, kind: Kind = 'record') {
    const db = yield* Db;
    const [row] = yield* db.select().from(gamePost).where(postKey(sessionId, kind));

    return row;
});

export const postStateOf = (row: typeof gamePost.$inferSelect | undefined, now: Date): PostState => {
    if (row?.status === 'claimed') {
        return row.updatedAt > addMillis(now, -requestLeaseMs) ? 'busy' : 'uncertain';
    }

    return row?.status === 'sent' || row?.status === 'uncertain' ? row.status : 'none';
};

// Telegram did not say whether the post arrived. A tap on it does
export const adoptPost = Effect.fn('Core.adoptPost')(function* (sessionId: string, chatId: bigint, messageId: number) {
    const db = yield* Db;
    yield* db
        .update(gamePost)
        .set({ status: 'sent', messageId, shown: null })
        .where(
            and(
                postKey(sessionId, 'record'),
                eq(gamePost.chatId, chatId),
                isNull(gamePost.messageId),
                inArray(gamePost.status, ['uncertain', 'claimed'])
            )
        );
});

interface Publication {
    readonly sessionId: string;
    readonly target: GroupTarget;
    readonly approval: Approval;
    readonly isAgain: boolean;
    readonly now: Date;
}

export const gamePosts = <Failure, Requirements>(
    kind: Kind,
    render: (sessionId: string, now: Date) => Effect.Effect<Rendered, Failure, Requirements>
) => {
    // Votes come in bursts, and Telegram limits how often a bot writes to a group
    const spacingMs = kind === 'list' ? 3000 : 0;

    const confirmPost = Effect.fn('Core.confirmPost')(function* (sessionId: string, sent: Rendered, now: Date, nextEditAt: Date | null) {
        const db = yield* Db;
        const key = postKey(sessionId, kind);
        return yield* withCommunityLock(
            { id: sent.communityId },
            Effect.gen(function* () {
                // A concurrent vote must invalidate the receipt even if the previous mark was already null
                yield* db.select({ id: gamePost.sessionId }).from(gamePost).where(key).for('update');
                const newest = yield* render(sessionId, now);
                const mark = digestOf(sent.content);
                const isCurrent = digestOf(newest.content) === mark;
                yield* db
                    .update(gamePost)
                    .set({
                        shown: isCurrent ? mark : null,
                        refreshAt: newest.refreshAt,
                        nextEditAt,
                        editingAt: null
                    })
                    .where(key);

                return isCurrent;
            })
        );
    });

    const editOnce = Effect.fn('Core.editPostOnce')(function* (sessionId: string, deadline: Date) {
        const db = yield* Db;
        const now = yield* DateTime.nowAsDate;
        const key = postKey(sessionId, kind);
        const [row] = yield* db
            .update(gamePost)
            .set({ editingAt: now })
            .where(
                and(
                    key,
                    eq(gamePost.status, 'sent'),
                    or(isNull(gamePost.shown), lte(gamePost.refreshAt, now)),
                    or(isNull(gamePost.editingAt), lte(gamePost.editingAt, addMillis(now, -requestLeaseMs)))
                )
            )
            .returning();

        if (!isDefined(row?.chatId) || !isDefined(row.messageId)) {
            return false;
        }

        const release = db
            .update(gamePost)
            .set({ editingAt: null })
            .where(and(key, eq(gamePost.editingAt, now)));
        yield* Effect.addFinalizer(exit => (Exit.isFailure(exit) ? release.pipe(Effect.asVoid, Effect.orDie) : Effect.void));
        const wait = Math.max(0, (row.nextEditAt?.getTime() ?? 0) - now.getTime());
        if (addMillis(now, wait) > deadline) {
            yield* release;
            return false;
        }
        yield* Effect.sleep(wait);

        const at = yield* DateTime.nowAsDate;
        const sent = yield* render(sessionId, at);
        const refused = yield* writeToChat({
            target: { chatId: row.chatId, topicId: row.topicId },
            approval: { _tag: 'game_post', sessionId },
            content: { _tag: 'game_post', ...sent.content, messageId: row.messageId }
        }).pipe(
            Effect.as(null),
            Effect.catchTag('TelegramApiError', error => Effect.succeed(notModified.test(error.description) ? null : error))
        );
        const editedAt = yield* DateTime.nowAsDate;
        if (!isDefined(refused)) {
            return !(yield* confirmPost(sessionId, sent, editedAt, addMillis(editedAt, spacingMs)));
        }

        const gone = notFound.test(refused.description) ? { messageId: null, status: 'refused' as const } : {};
        const nextEditAt = addMillis(editedAt, Math.max(spacingMs, (refused.retryAfterSeconds ?? 0) * 1000));
        yield* db
            .update(gamePost)
            .set({ ...gone, nextEditAt, editingAt: null, shown: null })
            .where(and(key, eq(gamePost.messageId, row.messageId)));
        yield* Effect.logWarning('[post] edit refused');

        return refused.isUncertain || isDefined(refused.retryAfterSeconds);
    });

    const refreshPost = Effect.fn('Core.refreshPost')(function* (sessionId: string, deadline?: Date) {
        const now = yield* DateTime.nowAsDate;
        yield* editOnce(sessionId, deadline ?? addMillis(now, refreshMs)).pipe(
            Effect.scoped,
            Effect.repeat({ while: isStale => isStale, times: mostEdits })
        );
    });

    const claimPost = Effect.fn('Core.claimPost')(function* ({ sessionId, target, isAgain, now }: Publication) {
        const db = yield* Db;
        const row = yield* postRowOf(sessionId, kind);
        const state = postStateOf(row, now);
        if (state === 'sent' || state === 'busy' || (state === 'uncertain' && !isAgain) || (kind === 'list' && isDefined(row))) {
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
            .values({ ...claim, sessionId, kind })
            .onConflictDoUpdate({ target: [gamePost.sessionId, gamePost.kind], set: claim });

        return { state, isClaimed: true };
    });

    const publishPost = Effect.fn('Core.publishPost')(function* (input: Publication) {
        const db = yield* Db;
        const { sessionId, target, approval, now } = input;
        const sent = yield* render(sessionId, now);
        const { state, isClaimed } = yield* withCommunityLock({ id: sent.communityId }, claimPost(input));
        if (!isClaimed) {
            return state;
        }

        const key = postKey(sessionId, kind);
        const saveFailure = (status: 'uncertain' | 'refused') =>
            db
                .update(gamePost)
                .set({ status })
                .where(and(key, isNull(gamePost.messageId)));
        const outcome = yield* writeToChat({
            target,
            approval,
            content: { _tag: 'game_post', ...sent.content, messageId: null }
        }).pipe(
            Effect.tap(({ messageId }) =>
                db.transaction(() =>
                    Effect.gen(function* () {
                        yield* db.update(gamePost).set({ status: 'sent', messageId, editingAt: now }).where(key);
                        if (kind === 'list') {
                            yield* db
                                .insert(messageRef)
                                .values({
                                    chatId: target.chatId,
                                    messageId,
                                    purpose: 'game_card',
                                    entityType: 'session',
                                    entityId: sessionId
                                })
                                .onConflictDoNothing();
                        }
                    })
                )
            ),
            Effect.as<PostState>('sent'),
            Effect.catchTag('TelegramApiError', error =>
                error.isUncertain
                    ? saveFailure('uncertain').pipe(
                          Effect.andThen(postRowOf(sessionId, kind)),
                          Effect.map(row => postStateOf(row, now))
                      )
                    : saveFailure('refused').pipe(Effect.andThen(Effect.fail(error)))
            ),
            Effect.tapErrorTag('ActionFailedError', () => saveFailure('refused')),
            Effect.onInterrupt(() => saveFailure('uncertain').pipe(Effect.orDie))
        );

        const confirmedAt = yield* DateTime.nowAsDate;
        const confirm = confirmPost(sessionId, sent, confirmedAt, null).pipe(
            Effect.onError(() =>
                db
                    .update(gamePost)
                    .set({ editingAt: null })
                    .where(and(key, eq(gamePost.editingAt, now)))
                    .pipe(Effect.orDie)
            )
        );
        if (outcome === 'sent' && !(yield* confirm)) {
            const lists = yield* ChangedLists;
            // The approver's tap does not wait for a burst of votes
            yield* kind === 'list' && isDefined(lists) ? Effect.sync(() => lists.add(sessionId)) : refreshPost(sessionId);
        }

        return outcome;
    });

    return { publishPost, refreshPost };
};

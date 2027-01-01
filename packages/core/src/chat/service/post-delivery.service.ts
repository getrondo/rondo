import { isDefined } from '@rnw-community/shared';
import { DbService, gamePost, messageRef, GamePostKindEnum, LineupDeliveryStatusEnum, MessagePurposeEnum } from '@rondo/db';
import { and, eq, inArray, isNull, lte, or } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { requestLeaseMs } from '../../@generic/constant/request-lease-ms.constant.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { digestOf } from '../../@generic/util/digest-of.util.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { firstListDue } from '../../post/util/first-list-due.util.ts';
import { postStateOf } from '../util/post-state-of.util.ts';

import { ChatService } from './chat.service.ts';

import type { PublicationInterface } from '../interface/publication.interface.ts';
import type { RenderedPostInterface } from '../interface/rendered-post.interface.ts';
import type { PostStateType } from '../type/post-state.type.ts';
import type { CommunityIdType, SessionIdType } from '@rondo/contracts';

const postKey = (sessionId: SessionIdType, kind: GamePostKindEnum) => and(eq(gamePost.sessionId, sessionId), eq(gamePost.kind, kind));

const notModified = /message is not modified/iu;

const notFound = /message to edit not found/iu;

export class PostDeliveryService extends Context.Service<PostDeliveryService>()('@rondo/core/PostDeliveryService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const chatService = yield* ChatService;

        const rowOf = Effect.fn('PostDeliveryService.rowOf')(function* (
            sessionId: SessionIdType,
            kind: GamePostKindEnum = GamePostKindEnum.RECORD
        ) {
            const [row] = yield* db.select().from(gamePost).where(postKey(sessionId, kind));

            return row;
        });

        // Telegram did not say whether the post arrived. A tap on it does
        const adopt = Effect.fn('PostDeliveryService.adopt')(function* (sessionId: SessionIdType, chatId: bigint, messageId: number) {
            yield* db
                .update(gamePost)
                .set({ status: LineupDeliveryStatusEnum.SENT, messageId, shown: null })
                .where(
                    and(
                        postKey(sessionId, GamePostKindEnum.RECORD),
                        eq(gamePost.chatId, chatId),
                        isNull(gamePost.messageId),
                        inArray(gamePost.status, [LineupDeliveryStatusEnum.UNCERTAIN, LineupDeliveryStatusEnum.CLAIMED])
                    )
                );
        });

        const posts = <Failure, Requirements>(
            kind: GamePostKindEnum,
            render: (sessionId: SessionIdType, now: Date) => Effect.Effect<RenderedPostInterface, Failure, Requirements>
        ) => {
            // Votes come in bursts, and Telegram limits how often a bot writes to a group
            const spacingMs = kind === GamePostKindEnum.LIST ? 3000 : 0;

            const confirmPost = Effect.fn('PostDeliveryService.confirmPost')(function* (
                sessionId: SessionIdType,
                communityId: CommunityIdType,
                { mark, now, nextEditAt }: { readonly mark: string; readonly now: Date; readonly nextEditAt: Date | null }
            ) {
                const key = postKey(sessionId, kind);
                return yield* db.withCommunityLock(
                    { id: communityId },
                    Effect.gen(function* () {
                        // A concurrent vote must invalidate the receipt even if the previous mark was already null
                        const [row] = yield* db.select({ memory: gamePost.memory }).from(gamePost).where(key).for('update');
                        const newest = yield* render(sessionId, now);
                        const isCurrent = digestOf(newest.content(row?.memory ?? null)) === mark;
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

            const editOnce = Effect.fn('PostDeliveryService.editOnce')(function* (sessionId: SessionIdType, deadline: Date) {
                const now = yield* DateTime.nowAsDate;
                const key = postKey(sessionId, kind);
                const [row] = yield* db
                    .update(gamePost)
                    .set({ editingAt: now })
                    .where(
                        and(
                            key,
                            eq(gamePost.status, LineupDeliveryStatusEnum.SENT),
                            or(isNull(gamePost.shown), lte(gamePost.refreshAt, now)),
                            or(isNull(gamePost.editingAt), lte(gamePost.editingAt, addMillis(now, -requestLeaseMs)))
                        )
                    )
                    .returning();

                if (!isDefined(row?.chatId) || !isDefined(row.messageId)) {
                    return null;
                }

                const release = db
                    .update(gamePost)
                    .set({ editingAt: null })
                    .where(and(key, eq(gamePost.editingAt, now)));
                yield* Effect.addFinalizer(exit => (exit._tag === 'Failure' ? release.pipe(Effect.asVoid, Effect.orDie) : Effect.void));
                const wait = Math.max(0, (row.nextEditAt?.getTime() ?? 0) - now.getTime());
                if (addMillis(now, wait) > deadline) {
                    yield* release;
                    return false;
                }
                yield* Effect.sleep(wait);

                const at = yield* DateTime.nowAsDate;
                const sent = yield* render(sessionId, at);
                const content = sent.content(row.memory);
                const refused = yield* chatService
                    .write({
                        target: { chatId: row.chatId, topicId: row.topicId },
                        approval: { _tag: 'game_post', sessionId },
                        content: { _tag: 'game_post', ...content, messageId: row.messageId }
                    })
                    .pipe(
                        Effect.as(null),
                        Effect.catchTag('TelegramApiError', error => Effect.succeed(notModified.test(error.description) ? null : error))
                    );
                const editedAt = yield* DateTime.nowAsDate;
                if (!isDefined(refused)) {
                    const nextEditAt = addMillis(editedAt, spacingMs);
                    return !(yield* confirmPost(sessionId, sent.communityId, { mark: digestOf(content), now: editedAt, nextEditAt }));
                }

                const gone = notFound.test(refused.description) ? { messageId: null, status: LineupDeliveryStatusEnum.REFUSED } : {};
                const nextEditAt = addMillis(editedAt, Math.max(spacingMs, (refused.retryAfterSeconds ?? 0) * 1000));
                yield* db
                    .update(gamePost)
                    .set({ ...gone, nextEditAt, editingAt: null, shown: null })
                    .where(and(key, eq(gamePost.messageId, row.messageId)));
                yield* Effect.logWarning('[post] edit refused', causeCodes(refused));

                return refused.isUncertain || isDefined(refused.retryAfterSeconds);
            });

            const refreshPost = Effect.fn('PostDeliveryService.refreshPost')(function* (sessionId: SessionIdType, deadline?: Date) {
                const now = yield* DateTime.nowAsDate;
                return yield* editOnce(sessionId, deadline ?? addMillis(now, 10_000)).pipe(
                    Effect.scoped,
                    Effect.repeat({ while: isStale => isStale === true, times: 10 })
                );
            });

            const claimPost = Effect.fn('PostDeliveryService.claimPost')(function* (input: PublicationInterface<Failure>) {
                const { sessionId, target, isAgain, now, checkMemory } = input;
                const row = yield* rowOf(sessionId, kind);
                const state = postStateOf(row, now);
                const uncertain = state === LineupDeliveryStatusEnum.UNCERTAIN && isAgain !== true;
                if (state === LineupDeliveryStatusEnum.SENT || state === 'busy' || uncertain) {
                    return { state, isClaimed: false, approved: null, omitted: false };
                }
                // Only edits reuse a saved line. A new send keeps the old reservation but needs fresh approval
                let approved = null;
                if (isDefined(checkMemory) && !isDefined(row?.memoryMonth)) {
                    approved = yield* checkMemory;
                }
                const claim = {
                    memory: approved?.line ?? null,
                    memoryMonth: approved?.month ?? row?.memoryMonth ?? null,
                    status: LineupDeliveryStatusEnum.CLAIMED,
                    editingAt: null,
                    chatId: target.chatId,
                    topicId: target.topicId,
                    messageId: null,
                    shown: null,
                    updatedAt: now
                };
                const [claimed] = yield* db
                    .insert(gamePost)
                    .values({ ...claim, sessionId, kind })
                    .onConflictDoUpdate({
                        target: [gamePost.sessionId, gamePost.kind],
                        set: claim,
                        ...(kind === GamePostKindEnum.LIST ? { setWhere: firstListDue(now) } : {})
                    })
                    .returning({ id: gamePost.sessionId });
                const omitted = !isDefined(claim.memory) && (isDefined(row?.memory) || isDefined(checkMemory));
                return { state, isClaimed: isDefined(claimed), approved, omitted };
            });

            const publishPost = Effect.fn('PostDeliveryService.publishPost')(function* (input: PublicationInterface<Failure>) {
                const { sessionId, target, approval, now } = input;
                const sent = yield* render(sessionId, now);
                const { state, isClaimed, approved, omitted } = yield* db.withCommunityLock({ id: sent.communityId }, claimPost(input));
                if (!isClaimed) {
                    return { state, omitted: false };
                }

                const key = postKey(sessionId, kind);
                const saveFailure = (status: LineupDeliveryStatusEnum.UNCERTAIN | LineupDeliveryStatusEnum.REFUSED, wait = 0) =>
                    DateTime.nowAsDate.pipe(
                        Effect.flatMap(at =>
                            db
                                .update(gamePost)
                                .set({
                                    status,
                                    nextEditAt: wait > 0 ? addMillis(at, wait * 1000) : null,
                                    ...(status === LineupDeliveryStatusEnum.REFUSED && isDefined(approved)
                                        ? { memory: null, memoryMonth: null }
                                        : {})
                                })
                                .where(and(key, isNull(gamePost.messageId)))
                        )
                    );
                const content = sent.content(approved?.line ?? null);
                const outcome = yield* chatService
                    .write({
                        target,
                        approval,
                        content: { _tag: 'game_post', ...content, messageId: null }
                    })
                    .pipe(
                        Effect.tap(({ messageId }) =>
                            db.transaction(() =>
                                Effect.gen(function* () {
                                    yield* db
                                        .update(gamePost)
                                        .set({ status: LineupDeliveryStatusEnum.SENT, messageId, editingAt: now })
                                        .where(key);
                                    if (kind === GamePostKindEnum.LIST) {
                                        yield* db
                                            .insert(messageRef)
                                            .values({
                                                chatId: target.chatId,
                                                messageId,
                                                purpose: MessagePurposeEnum.GAME_CARD,
                                                entityType: 'session',
                                                entityId: sessionId
                                            })
                                            .onConflictDoNothing();
                                    }
                                })
                            )
                        ),
                        Effect.as<PostStateType>(LineupDeliveryStatusEnum.SENT),
                        Effect.catchTag('TelegramApiError', error =>
                            error.isUncertain
                                ? Effect.logWarning('[post] delivery uncertain', causeCodes(error)).pipe(
                                      Effect.andThen(saveFailure(LineupDeliveryStatusEnum.UNCERTAIN)),
                                      Effect.andThen(rowOf(sessionId, kind)),
                                      Effect.map(row => postStateOf(row, now))
                                  )
                                : saveFailure(LineupDeliveryStatusEnum.REFUSED, error.retryAfterSeconds ?? 0).pipe(
                                      Effect.andThen(Effect.fail(error))
                                  )
                        ),
                        Effect.tapErrorTag('ActionFailedError', () => saveFailure(LineupDeliveryStatusEnum.REFUSED)),
                        Effect.onInterrupt(() => saveFailure(LineupDeliveryStatusEnum.UNCERTAIN).pipe(Effect.orDie))
                    );

                const receipt = { mark: digestOf(content), now: yield* DateTime.nowAsDate, nextEditAt: null };
                const confirm = confirmPost(sessionId, sent.communityId, receipt).pipe(
                    Effect.onError(() =>
                        db
                            .update(gamePost)
                            .set({ editingAt: null })
                            .where(and(key, eq(gamePost.editingAt, now)))
                            .pipe(Effect.orDie)
                    )
                );
                if (outcome === LineupDeliveryStatusEnum.SENT && !(yield* confirm)) {
                    const changes = yield* GamePostService.changedLists;
                    // The approver's tap does not wait for a burst of votes
                    yield* kind === GamePostKindEnum.LIST && isDefined(changes)
                        ? Effect.sync(() => changes.lists.add(sessionId))
                        : refreshPost(sessionId);
                }

                return { state: outcome, omitted };
            });

            return { publishPost, refreshPost };
        };

        return { rowOf, adopt, posts };
    })
}) {
    static readonly layer = Layer.effect(PostDeliveryService, PostDeliveryService.make);
}

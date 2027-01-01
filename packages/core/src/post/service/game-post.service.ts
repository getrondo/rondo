import { isString } from '@rnw-community/shared';
import {
    gamePost,
    telegramChat,
    telegramPoll,
    pendingAction,
    PendingActionStatusEnum,
    DbService,
    GamePostKindEnum,
    LineupDeliveryStatusEnum
} from '@rondo/db';
import { eq, and, or, inArray, isNull, isNotNull, lte, type SQL, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { firstListDue } from '../util/first-list-due.util.ts';

import type { SessionIdType, PersonIdType } from '@rondo/contracts';

interface UpdatePosts {
    readonly lists: Set<SessionIdType>;
    readonly polls: Set<SessionIdType>;
}

const changedLists = Context.Reference<UpdatePosts | null>('@rondo/core/ChangedLists', { defaultValue: () => null });

export class GamePostService extends Context.Service<GamePostService>()('@rondo/core/GamePostService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const markStale = Effect.fn('GamePostService.markStale')(function* (
            game: SessionIdType | SQL,
            kind: GamePostKindEnum | 'both' = GamePostKindEnum.RECORD
        ) {
            const changed = yield* db
                .update(gamePost)
                // A vote invalidates the displayed list, but must not renew a dead worker's claim
                .set({ shown: null, updatedAt: sql`${gamePost.updatedAt}` })
                .where(
                    and(
                        or(
                            eq(gamePost.status, LineupDeliveryStatusEnum.SENT),
                            and(
                                eq(gamePost.kind, GamePostKindEnum.LIST),
                                // A vote during the first send makes the receipt wait and see the change
                                or(
                                    isNull(gamePost.status),
                                    inArray(gamePost.status, [LineupDeliveryStatusEnum.REFUSED, LineupDeliveryStatusEnum.CLAIMED])
                                )
                            )
                        ),
                        isString(game) ? eq(gamePost.sessionId, game) : game,
                        ...(kind === 'both' ? [] : [eq(gamePost.kind, kind)])
                    )
                )
                .returning({ id: gamePost.sessionId, kind: gamePost.kind });
            const changes = yield* changedLists;
            for (const row of changed) {
                if (row.kind === GamePostKindEnum.LIST) {
                    changes?.lists.add(row.id);
                }
            }
        });

        // A list of a past game keeps the names it had, unless a person is erased
        const invalidateNames = Effect.fn('GamePostService.invalidateNames')(function* (
            personIds: readonly PersonIdType[],
            games: 'recruiting' | 'all' = 'recruiting'
        ) {
            const people = sql`any(${sql.param([...personIds])}::uuid[])`;
            return yield* markStale(
                sql`${gamePost.sessionId} in (
        select session_id from scheduling.signup where person_id = ${people} or guest_of_person_id = ${people}
        union select session_id from play.team_member where person_id = ${people}
        union select session_id from play.lineup_entry where person_id = ${people}
    )${games === 'all' ? sql`` : sql` and ${gamePost.refreshAt} is not null`}`,
                GamePostKindEnum.LIST
            );
        });

        const firstListApproval = Effect.fn('GamePostService.firstListApproval')(function* (sessionId: SessionIdType, now: Date) {
            const [approved] = yield* db
                .select({
                    chatId: telegramPoll.chatId,
                    topicId: gamePost.topicId,
                    approver: pendingAction.approverTgUserId,
                    requester: pendingAction.requestedByTgUserId
                })
                .from(gamePost)
                .innerJoin(telegramPoll, and(eq(telegramPoll.sessionId, gamePost.sessionId), eq(telegramPoll.chatId, gamePost.chatId)))
                .innerJoin(pendingAction, sql`${pendingAction.result} ->> 'pollId' = ${telegramPoll.pollId}`)
                .where(
                    and(
                        eq(gamePost.sessionId, sessionId),
                        firstListDue(now),
                        isNull(telegramPoll.closedAt),
                        eq(pendingAction.status, PendingActionStatusEnum.CONFIRMED),
                        inArray(pendingAction.kind, ['create_session', 'announce_session'])
                    )
                )
                .limit(1);
            return approved;
        });

        const dueForRepair = Effect.fn('GamePostService.dueForRepair')(function* (now: Date) {
            return yield* db
                .select({ sessionId: gamePost.sessionId, kind: gamePost.kind })
                .from(gamePost)
                // A group that is switched off waits until it is on again
                .innerJoin(telegramChat, and(eq(telegramChat.chatId, gamePost.chatId), eq(telegramChat.isPosting, true)))
                // However old the game is, because an erased player may stand on any post
                .where(
                    or(
                        firstListDue(now),
                        and(
                            eq(gamePost.status, LineupDeliveryStatusEnum.SENT),
                            isNotNull(gamePost.messageId),
                            or(isNull(gamePost.shown), lte(gamePost.refreshAt, now))
                        )
                    )
                )
                .orderBy(gamePost.updatedAt)
                .limit(20);
        });

        return { dueForRepair, markStale, invalidateNames, firstListApproval };
    })
}) {
    static readonly changedLists = changedLists;
    static readonly layer = Layer.effect(GamePostService, GamePostService.make);
}

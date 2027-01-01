import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, type PersonIdType, RecordSourceEnum, SessionStatusEnum } from '@rondo/contracts';
import {
    DbService,
    gamePost,
    importedPoll,
    lineupEntry,
    messageRef,
    pendingAction,
    pollVote,
    session,
    signup,
    teamMember,
    telegramAccount,
    telegramPoll,
    GamePostKindEnum
} from '@rondo/db';
import { pollWait } from '@rondo/telegram';
import { and, eq, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { requestLeaseMs } from '../../@generic/constant/request-lease-ms.constant.ts';
import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { blocked } from '../../@generic/util/blocked.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { postStateOf } from '../../chat/util/post-state-of.util.ts';
import { AccessService } from '../../community/service/access.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { isSettledPoll } from '../../post/util/is-settled-poll.util.ts';
import { PlayerListService } from '../../signup/service/player-list.service.ts';

import type { ApprovalType } from '../../chat/type/approval.type.ts';

const canStop = (polls: readonly (typeof telegramPoll.$inferSelect)[]) =>
    isNotEmptyArray(polls) && polls.every(poll => poll.messageId > 0 && !isDefined(poll.closedAt));

const refusedDelete = ActionFailedError.make({ failure: { code: 'not_deletable' } });

const listStillShown = ActionFailedError.make({ failure: { code: 'poll_not_closed' } });

export class SessionDeletionService extends Context.Service<SessionDeletionService>()('@rondo/core/SessionDeletionService', {
    make: Effect.gen(function* () {
        const accessService = yield* AccessService;
        const db = yield* DbService;
        const chatService = yield* ChatService;
        const playerListService = yield* PlayerListService;
        const gamePostService = yield* GamePostService;
        const auditService = yield* AuditService;

        const hasOnlyAdminVotes = Effect.fn('SessionDeletionService.hasOnlyAdminVotes')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType
        ) {
            const admins = yield* accessService.adminPersonIds(communityId);
            const signed = yield* db
                .select({ personId: signup.personId, guestOf: signup.guestOfPersonId })
                .from(signup)
                .where(eq(signup.sessionId, sessionId));
            const voters = yield* db
                .select({ personId: telegramAccount.personId })
                .from(pollVote)
                .leftJoin(telegramAccount, eq(telegramAccount.tgUserId, pollVote.tgUserId))
                .where(eq(pollVote.sessionId, sessionId));
            const lineup = yield* db
                .select({ personId: lineupEntry.personId, guestOf: lineupEntry.guestOfPersonId })
                .from(lineupEntry)
                .where(eq(lineupEntry.sessionId, sessionId));
            const teams = yield* db.select({ personId: teamMember.personId }).from(teamMember).where(eq(teamMember.sessionId, sessionId));

            return [...signed, ...voters, ...lineup, ...teams].every(
                entry => isDefined(entry.personId) && admins.has(entry.personId) && !('guestOf' in entry && isDefined(entry.guestOf))
            );
        });

        const isDeletableGame = Effect.fn('SessionDeletionService.isDeletableGame')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            today: string
        ) {
            const [row] = yield* db
                .select({ source: session.source, localDate: session.localDate })
                .from(session)
                .where(and(eq(session.id, sessionId), eq(session.communityId, communityId)));
            if (!isDefined(row) || row.source !== RecordSourceEnum.BOT || row.localDate < today) {
                return false;
            }
            const created = and(
                eq(pendingAction.communityId, communityId),
                eq(pendingAction.kind, 'create_session'),
                sql`${pendingAction.result} ->> 'sessionId' = ${sessionId}`
            );
            if (
                (yield* db.$count(importedPoll, eq(importedPoll.sessionId, sessionId))) > 0 ||
                (yield* db.$count(pendingAction, created)) === 0
            ) {
                return false;
            }
            return yield* hasOnlyAdminVotes(communityId, sessionId);
        });

        const isDeletable = Effect.fn('SessionDeletionService.isDeletable')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            today: string
        ) {
            const polls = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));
            return canStop(polls) && (yield* isDeletableGame(communityId, sessionId, today));
        });

        const stopForDelete = Effect.fn('SessionDeletionService.stopForDelete')(function* (
            poll: typeof telegramPoll.$inferSelect,
            approval: ApprovalType
        ) {
            const stopped = yield* chatService
                .write({
                    target: { chatId: poll.chatId, topicId: null },
                    approval,
                    content: { _tag: 'stop_poll', messageId: poll.messageId },
                    options: pollWait
                })
                .pipe(
                    Effect.map(({ voters }) => voters),
                    Effect.catchTag('TelegramApiError', error =>
                        isSettledPoll(error.description)
                            ? Effect.succeed(null)
                            : Effect.logWarning('poll_stop_failed', { isUncertain: error.isUncertain }).pipe(
                                  Effect.andThen(ActionFailedError.make({ failure: { code: 'poll_not_closed' } }))
                              )
                    ),
                    Effect.catchTag('ActionFailedError', error =>
                        error.failure.code === 'group_off' ? ActionFailedError.make({ failure: { code: 'poll_left_open' } }) : error
                    )
                );
            const closedAt = yield* DateTime.nowAsDate;
            yield* db.update(telegramPoll).set({ closedAt }).where(eq(telegramPoll.pollId, poll.pollId));
            return { pollId: poll.pollId, stopped };
        });

        const retireList = Effect.fn('SessionDeletionService.retireList')(function* (
            sessionId: SessionIdType,
            list: typeof gamePost.$inferSelect | undefined
        ) {
            if (!isDefined(list?.chatId) || !isDefined(list.messageId)) {
                return;
            }
            const now = yield* DateTime.nowAsDate;
            const { content } = yield* playerListService.render(sessionId, now, SessionStatusEnum.CANCELLED);
            yield* chatService
                .write({
                    target: { chatId: list.chatId, topicId: list.topicId },
                    approval: { _tag: 'game_post', sessionId },
                    content: { _tag: 'game_post', ...content(), messageId: list.messageId },
                    options: pollWait
                })
                .pipe(
                    Effect.catchTags({
                        // Nothing may be written to a group that is switched off, and the deletion does not wait for it
                        ActionFailedError: ({ failure }) =>
                            failure.code === 'group_off'
                                ? Effect.succeed(null)
                                : Effect.logWarning('list_retire_refused', failure.code).pipe(Effect.as(null)),
                        TelegramApiError: error =>
                            Effect.gen(function* () {
                                if (!/message is not modified/iu.test(error.description)) {
                                    yield* Effect.logWarning('list_retire_failed', { isUncertain: error.isUncertain });
                                }
                                return error.isUncertain || error.isRateLimited ? yield* listStillShown : null;
                            })
                    })
                );
        });

        const deleteGame = Effect.fn('SessionDeletionService.deleteGame')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly sessionId: SessionIdType;
            readonly today: string;
            readonly actorPersonId: PersonIdType | null;
            readonly approval: ApprovalType;
        }) {
            const { sessionId, communityId, today } = input;
            const key = and(eq(gamePost.sessionId, sessionId), eq(gamePost.kind, GamePostKindEnum.LIST));
            const lockGame = db
                .select({ localDate: session.localDate, version: sql<string>`xmin::text` })
                .from(session)
                .where(and(eq(session.id, sessionId), eq(session.communityId, communityId)))
                .for('update');
            const reserve = db.withCommunityLock(
                { id: communityId },
                Effect.gen(function* () {
                    const [game] = yield* lockGame;
                    // Reserve the last edit even for a game without a list. A second delete must wait too.
                    const now = yield* DateTime.nowAsDate;
                    const [list] = yield* db.select().from(gamePost).where(key).for('update');
                    if (isDefined(list?.editingAt) && now.getTime() - list.editingAt.getTime() < requestLeaseMs) {
                        return yield* ActionFailedError.make({ failure: { code: 'lock_timeout' } });
                    }
                    const polls = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));
                    if (!isDefined(game) || !canStop(polls) || !(yield* isDeletableGame(communityId, sessionId, today))) {
                        return yield* refusedDelete;
                    }
                    if (
                        postStateOf(list, now) === 'busy' ||
                        (isDefined(list?.messageId) && (list.nextEditAt ?? now).getTime() > now.getTime() + 3000)
                    ) {
                        return yield* listStillShown;
                    }
                    yield* gamePostService.markStale(sessionId, GamePostKindEnum.LIST);
                    yield* db
                        .insert(gamePost)
                        .values({ sessionId, kind: GamePostKindEnum.LIST, editingAt: now })
                        .onConflictDoUpdate({ target: [gamePost.sessionId, gamePost.kind], set: { editingAt: now } });
                    return { game, list, polls, now };
                })
            );
            const owned = (at: Date) => and(key, eq(gamePost.editingAt, at));
            const remove = Effect.fn('SessionDeletionService.remove')(function* (claim: Effect.Success<typeof reserve>) {
                // A stopped poll cannot be opened again. Retire the list first.
                yield* retireList(sessionId, claim.list);
                const receipts = yield* Effect.all(
                    Array.from(claim.polls, poll => stopForDelete(poll, input.approval)),
                    { concurrency: 1 }
                );
                const uncounted = ActionFailedError.make({ failure: { code: 'votes_uncounted' } });
                return yield* db
                    .withCommunityLock(
                        { id: communityId },
                        Effect.gen(function* () {
                            const [game] = yield* lockGame;
                            const [lease] = yield* db.select().from(gamePost).where(owned(claim.now)).for('update');
                            const count = yield* db.$count(telegramPoll, eq(telegramPoll.sessionId, sessionId));
                            if (
                                !isDefined(game) ||
                                game.version !== claim.game.version ||
                                !isDefined(lease) ||
                                count !== receipts.length ||
                                !(yield* isDeletableGame(communityId, sessionId, today))
                            ) {
                                return yield* uncounted;
                            }
                            for (const { pollId, stopped } of receipts) {
                                if (!isDefined(stopped)) {
                                    return yield* uncounted;
                                }
                                const stored = yield* db.$count(pollVote, eq(pollVote.pollId, pollId));
                                if (stopped > stored) {
                                    return yield* ActionFailedError.make({ failure: { code: 'votes_unseen' } });
                                }
                            }
                            yield* db.delete(pollVote).where(eq(pollVote.sessionId, sessionId));
                            yield* db
                                .delete(messageRef)
                                .where(and(eq(messageRef.entityType, 'session'), eq(messageRef.entityId, sessionId)));
                            yield* db.delete(session).where(eq(session.id, sessionId));
                            yield* auditService.record({
                                communityId,
                                actorPersonId: input.actorPersonId,
                                action: 'session.delete',
                                entityType: 'session',
                                entityId: sessionId,
                                diff: { localDate: game.localDate, polls: count }
                            });
                            return sessionId;
                        })
                    )
                    .pipe(
                        Effect.retry({ while: blocked, times: 2 }),
                        Effect.mapError(error => (blocked(error) ? uncounted : error))
                    );
            });
            return yield* Effect.acquireUseRelease(reserve, remove, (claim, exit) => {
                if (exit._tag === 'Success') {
                    return Effect.void;
                }
                return db
                    .update(gamePost)
                    .set({ editingAt: null })
                    .where(owned(claim.now))
                    .pipe(Effect.catchCause(() => Effect.logWarning('delete_release_failed', { sessionId })));
            });
        });

        return { hasOnlyAdminVotes, isDeletable, deleteGame };
    })
}) {
    static readonly layer = Layer.effect(SessionDeletionService, SessionDeletionService.make);
}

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
    GamePostKindEnum,
    LineupDeliveryStatusEnum
} from '@rondo/db';
import { maxWaitInTransaction } from '@rondo/telegram';
import { and, count, eq, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { postStateOf } from '../../chat/util/post-state-of.util.ts';
import { AccessService } from '../../community/service/access.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { isSettledPoll } from '../../post/util/is-settled-poll.util.ts';
import { PlayerListService } from '../../signup/service/player-list.service.ts';

import type { ApprovalType } from '../../chat/type/approval.type.ts';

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
            const [foreign] = yield* db.select({ count: count() }).from(importedPoll).where(eq(importedPoll.sessionId, sessionId));
            const [created] = yield* db
                .select({ count: count() })
                .from(pendingAction)
                .where(
                    and(
                        eq(pendingAction.communityId, communityId),
                        eq(pendingAction.kind, 'create_session'),
                        sql`${pendingAction.result} ->> 'sessionId' = ${sessionId}`
                    )
                );

            if (
                !isDefined(row) ||
                row.source !== RecordSourceEnum.BOT ||
                row.localDate < today ||
                (foreign?.count ?? 0) > 0 ||
                (created?.count ?? 0) === 0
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
            const polls = yield* db
                .select({ closedAt: telegramPoll.closedAt })
                .from(telegramPoll)
                .where(eq(telegramPoll.sessionId, sessionId));

            if (!isNotEmptyArray(polls) || polls.some(poll => isDefined(poll.closedAt))) {
                return false;
            }

            return yield* isDeletableGame(communityId, sessionId, today);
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
                    options: maxWaitInTransaction
                })
                .pipe(
                    Effect.map(({ voters }) => voters),
                    Effect.catchTag('TelegramApiError', error =>
                        isSettledPoll(error.description)
                            ? Effect.succeed(null)
                            : Effect.logWarning('poll_stop_failed', causeCodes(error)).pipe(
                                  Effect.andThen(ActionFailedError.make({ failure: { code: 'poll_not_closed' } }))
                              )
                    ),
                    Effect.catchTag('ActionFailedError', error =>
                        error.failure.code === 'group_off' ? ActionFailedError.make({ failure: { code: 'poll_left_open' } }) : error
                    )
                );
            const closedAt = yield* DateTime.nowAsDate;
            yield* db.update(telegramPoll).set({ closedAt }).where(eq(telegramPoll.pollId, poll.pollId));
            const [stored] = yield* db.select({ count: count() }).from(pollVote).where(eq(pollVote.pollId, poll.pollId));

            if (!isDefined(stopped)) {
                return 'uncounted' as const;
            }

            return stopped > (stored?.count ?? 0) ? ('unseen' as const) : ('counted' as const);
        });

        const lockList = Effect.fn('SessionDeletionService.lockList')(function* (sessionId: SessionIdType) {
            const now = yield* DateTime.nowAsDate;
            const [list] = yield* db
                .select()
                .from(gamePost)
                .where(and(eq(gamePost.sessionId, sessionId), eq(gamePost.kind, GamePostKindEnum.LIST)))
                .for('update');
            // An edit since the mark below would leave nothing to repair the list with
            const isEdited = list?.status === LineupDeliveryStatusEnum.SENT && (isDefined(list.editingAt) || isDefined(list.shown));

            if (isDefined(list) && (postStateOf(list, now) === 'busy' || isEdited || (list.nextEditAt ?? now) > addMillis(now, 3000))) {
                return yield* listStillShown;
            }

            return list;
        });

        // Nothing can edit the list once the game is gone, so the game stays until Telegram took the last edit
        const retireList = Effect.fn('SessionDeletionService.retireList')(function* (sessionId: SessionIdType) {
            const list = yield* lockList(sessionId);
            if (!isDefined(list?.chatId) || !isDefined(list.messageId)) {
                return;
            }
            const now = yield* DateTime.nowAsDate;
            const { content } = yield* playerListService.render(sessionId, now, SessionStatusEnum.CANCELLED);
            yield* chatService
                .write({
                    target: { chatId: list.chatId, topicId: list.topicId },
                    approval: { _tag: 'game_post', sessionId },
                    content: { _tag: 'game_post', ...content, messageId: list.messageId },
                    options: maxWaitInTransaction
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
                                    yield* Effect.logWarning('list_retire_failed', causeCodes(error));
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
            // Outside the transaction: the list may already say cancelled when the game has to stay
            yield* gamePostService.markStale(input.sessionId, GamePostKindEnum.LIST);
            const outcome = yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [game] = yield* db
                        .select({ localDate: session.localDate })
                        .from(session)
                        .where(and(eq(session.id, input.sessionId), eq(session.communityId, input.communityId)))
                        .for('update');

                    if (!isDefined(game) || !(yield* isDeletable(input.communityId, input.sessionId, input.today))) {
                        return yield* refusedDelete;
                    }

                    // Before the polls, because a stopped poll cannot be opened again
                    yield* retireList(input.sessionId);
                    const polls = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, input.sessionId));
                    const checks: ('counted' | 'unseen' | 'uncounted')[] = [];

                    for (const poll of polls) {
                        const check = yield* stopForDelete(poll, input.approval);
                        checks.push(check);
                    }

                    const kept = checks.find(check => check !== 'counted');

                    if (isDefined(kept)) {
                        return kept;
                    }

                    yield* db.delete(pollVote).where(eq(pollVote.sessionId, input.sessionId));
                    yield* db.delete(messageRef).where(and(eq(messageRef.entityType, 'session'), eq(messageRef.entityId, input.sessionId)));
                    yield* db.delete(session).where(eq(session.id, input.sessionId));
                    yield* auditService.record({
                        communityId: input.communityId,
                        actorPersonId: input.actorPersonId,
                        action: 'session.delete',
                        entityType: 'session',
                        entityId: input.sessionId,
                        diff: { localDate: game.localDate, polls: polls.length }
                    });

                    return 'deleted' as const;
                })
            );

            switch (outcome) {
                case 'unseen': {
                    return yield* ActionFailedError.make({
                        failure: { code: 'votes_unseen' }
                    });
                }

                case 'uncounted': {
                    return yield* ActionFailedError.make({
                        failure: { code: 'votes_uncounted' }
                    });
                }

                case 'deleted': {
                    return input.sessionId;
                }
                default: {
                    return outcome satisfies never;
                }
            }
        });

        return { hasOnlyAdminVotes, isDeletable, deleteGame };
    })
}) {
    static readonly layer = Layer.effect(SessionDeletionService, SessionDeletionService.make);
}

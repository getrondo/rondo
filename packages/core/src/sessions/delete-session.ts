import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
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
    telegramPoll
} from '@rondo/db';
import { maxWaitInTransaction } from '@rondo/telegram';
import { and, count, eq, sql } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { addMillis } from '../@generic/util/add-millis.util.ts';
import { AuditService } from '../audit/service/audit.service.ts';
import { ChatService } from '../chat/service/chat.service.ts';
import { postStateOf } from '../chat/util/post-state-of.util.ts';
import { AccessService } from '../community/service/access.service.ts';
import { GamePostService } from '../post/service/game-post.service.ts';
import { isSettledPoll } from '../post/util/is-settled-poll.util.ts';
import { PlayerListService } from '../signup/service/player-list.service.ts';

import type { ApprovalType } from '../chat/type/approval.type.ts';

export const hasOnlyAdminVotes = Effect.fn('Core.hasOnlyAdminVotes')(function* (communityId: string, sessionId: string) {
    const accessService = yield* AccessService;
    const db = yield* DbService;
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

const isDeletableGame = Effect.fn('Core.isDeletableGame')(function* (communityId: string, sessionId: string, today: string) {
    const db = yield* DbService;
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

    if (!isDefined(row) || row.source !== 'bot' || row.localDate < today || (foreign?.count ?? 0) > 0 || (created?.count ?? 0) === 0) {
        return false;
    }

    return yield* hasOnlyAdminVotes(communityId, sessionId);
});

export const isDeletableSession = Effect.fn('Core.isDeletableSession')(function* (communityId: string, sessionId: string, today: string) {
    const db = yield* DbService;
    const polls = yield* db.select({ closedAt: telegramPoll.closedAt }).from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));

    if (!isNotEmptyArray(polls) || polls.some(poll => isDefined(poll.closedAt))) {
        return false;
    }

    return yield* isDeletableGame(communityId, sessionId, today);
});

const refusedDelete = ActionFailedError.make({ failure: { code: 'not_deletable' } });

const stopForDelete = Effect.fn('Core.stopForDelete')(function* (poll: typeof telegramPoll.$inferSelect, approval: ApprovalType) {
    const chatService = yield* ChatService;
    const db = yield* DbService;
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
                isSettledPoll(error.description) ? Effect.succeed(null) : ActionFailedError.make({ failure: { code: 'poll_not_closed' } })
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

const listStillShown = ActionFailedError.make({ failure: { code: 'poll_not_closed' } });

const lockList = Effect.fn('Core.lockList')(function* (sessionId: string) {
    const db = yield* DbService;
    const now = yield* DateTime.nowAsDate;
    const [list] = yield* db
        .select()
        .from(gamePost)
        .where(and(eq(gamePost.sessionId, sessionId), eq(gamePost.kind, 'list')))
        .for('update');
    // An edit since the mark below would leave nothing to repair the list with
    const isEdited = list?.status === 'sent' && (isDefined(list.editingAt) || isDefined(list.shown));

    if (isDefined(list) && (postStateOf(list, now) === 'busy' || isEdited || (list.nextEditAt ?? now) > addMillis(now, 3000))) {
        return yield* listStillShown;
    }

    return list;
});

// Nothing can edit the list once the game is gone, so the game stays until Telegram took the last edit
const retireList = Effect.fn('Core.retireList')(function* (sessionId: string) {
    const playerListService = yield* PlayerListService;
    const chatService = yield* ChatService;

    const list = yield* lockList(sessionId);
    if (!isDefined(list?.chatId) || !isDefined(list.messageId)) {
        return;
    }
    const now = yield* DateTime.nowAsDate;
    const { content } = yield* playerListService.render(sessionId, now, 'cancelled');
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
                ActionFailedError: () => Effect.succeed(null),
                TelegramApiError: error => (error.isUncertain || error.isRateLimited ? Effect.fail(listStillShown) : Effect.succeed(null))
            })
        );
});

export const deleteSession = Effect.fn('Core.deleteSession')(function* (input: {
    readonly communityId: string;
    readonly sessionId: string;
    readonly today: string;
    readonly actorPersonId: string | null;
    readonly approval: ApprovalType;
}) {
    const gamePostService = yield* GamePostService;
    const db = yield* DbService;
    // Outside the transaction: the list may already say cancelled when the game has to stay
    yield* gamePostService.markStale(input.sessionId, 'list');
    const outcome = yield* db.transaction(() =>
        Effect.gen(function* () {
            const auditService = yield* AuditService;

            const [game] = yield* db
                .select({ localDate: session.localDate })
                .from(session)
                .where(and(eq(session.id, input.sessionId), eq(session.communityId, input.communityId)))
                .for('update');

            if (!isDefined(game) || !(yield* isDeletableSession(input.communityId, input.sessionId, input.today))) {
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

    if (outcome === 'unseen') {
        return yield* ActionFailedError.make({
            failure: { code: 'votes_unseen' }
        });
    }

    if (outcome === 'uncounted') {
        return yield* ActionFailedError.make({
            failure: { code: 'votes_uncounted' }
        });
    }

    return input.sessionId;
});

import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { PollChoiceEnum, type SignupRoleEnum } from '@rondo/contracts';
import { DbService, pendingAction, person, pollVote, session, signup, signupEvent, telegramPoll } from '@rondo/db';
import { and, asc, count, eq, inArray, isNull, ne, notExists, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { SquadService } from '../lineup/service/squad.service.ts';
import { TelegramAccountService } from '../person/service/telegram-account.service.ts';
import { primaryAccount } from '../person/util/primary-account.util.ts';
import { GamePostService } from '../post/service/game-post.service.ts';
import { PollPostService } from '../post/service/poll-post.service.ts';
import { isSettledPoll } from '../post/util/is-settled-poll.util.ts';
import { closedStatuses } from '../session/constant/closed-statuses.constant.ts';
import { isClosed } from '../session/util/is-closed.util.ts';
import { writeToChat, type Approval } from '../telegram/write-to-chat';

import { closureApproval } from './closure-approval';

import type { TelegramUserInterface } from '../person/interface/telegram-user.interface.ts';

const pollChoices = Object.values(PollChoiceEnum);

export interface PromotedPlayer {
    readonly personId: string;
    readonly displayName: string;
    readonly tgUserId: bigint | null;
}

export interface PollAnswerOutcome {
    readonly sessionId: string;
    readonly status: 'in' | 'out' | 'waitlisted';
    readonly promoted: readonly PromotedPlayer[];
}

const fieldPlayersIn = Effect.fn('Core.fieldPlayersIn')(function* (sessionId: string, exceptPersonId: string | null) {
    const db = yield* DbService;
    const conditions = [
        eq(signup.sessionId, sessionId),
        eq(signup.status, 'in'),
        eq(signup.role, 'field'),
        ...(isDefined(exceptPersonId) ? [ne(signup.personId, exceptPersonId)] : [])
    ];
    const [row] = yield* db
        .select({ value: count() })
        .from(signup)
        .where(and(...conditions));

    return row?.value ?? 0;
});

// Seats: field players who said yes, and squad members who play without a «yes»
export const seatsTaken = Effect.fn('Core.seatsTaken')(function* (sessionId: string, exceptPersonId: string | null = null) {
    const squadService = yield* SquadService;

    const unsigned = yield* squadService.unsigned(sessionId);
    const seated = unsigned.filter(member => member.role === 'field' && member.personId !== exceptPersonId);

    return (yield* fieldPlayersIn(sessionId, exceptPersonId)) + seated.length;
});

const writeSignup = Effect.fn('Core.writeSignup')(function* (input: {
    readonly sessionId: string;
    readonly personId: string;
    readonly role: `${SignupRoleEnum}`;
    readonly status: 'in' | 'out' | 'waitlisted';
}) {
    const db = yield* DbService;
    const [previous] = yield* db
        .select({ id: signup.id, status: signup.status, role: signup.role })
        .from(signup)
        .where(and(eq(signup.sessionId, input.sessionId), eq(signup.personId, input.personId)));

    // updatedAt orders the queue, but a repeated no still has to supersede a posted squad
    if (previous?.status === 'waitlisted' && input.status === 'waitlisted' && previous.role === input.role) {
        return;
    }

    const [stored] = yield* db
        .insert(signup)
        .values(input)
        .onConflictDoUpdate({ target: [signup.sessionId, signup.personId], set: { role: input.role, status: input.status } })
        .returning({ id: signup.id });

    if (previous?.status !== input.status) {
        yield* db.insert(signupEvent).values({
            signupId: stored?.id ?? '',
            fromStatus: previous?.status ?? null,
            toStatus: input.status,
            actorPersonId: input.personId
        });
    }
});

const promoteWaitlisted = Effect.fn('Core.promoteWaitlisted')(function* (sessionId: string, freeSeats: number | null) {
    const db = yield* DbService;

    if (isDefined(freeSeats) && freeSeats <= 0) {
        return [];
    }

    const account = primaryAccount(db, sessionId);
    const queue = db
        .select({ id: signup.id, personId: signup.personId, displayName: person.displayName, tgUserId: account.tgUserId })
        .from(signup)
        .innerJoin(person, eq(person.id, signup.personId))
        .leftJoin(account, eq(account.personId, signup.personId))
        .where(and(eq(signup.sessionId, sessionId), eq(signup.status, 'waitlisted')))
        .orderBy(asc(signup.updatedAt), asc(signup.id));
    const waiting = yield* isDefined(freeSeats) ? queue.limit(freeSeats) : queue;

    for (const entry of waiting) {
        yield* db.update(signup).set({ status: 'in' }).where(eq(signup.id, entry.id));
        yield* db.insert(signupEvent).values({ signupId: entry.id, fromStatus: 'waitlisted', toStatus: 'in' });
    }

    return waiting.map(({ personId, displayName, tgUserId }): PromotedPlayer => ({ personId, displayName, tgUserId }));
});

const refreshFullness = Effect.fn('Core.refreshFullness')(function* (sessionId: string, capacityMax: number | null) {
    const db = yield* DbService;

    const taken = isDefined(capacityMax) ? yield* seatsTaken(sessionId) : 0;
    const [current] = yield* db.select({ status: session.status }).from(session).where(eq(session.id, sessionId));

    if (current?.status === 'open' && isDefined(capacityMax) && taken >= capacityMax) {
        yield* db.update(session).set({ status: 'full' }).where(eq(session.id, sessionId));
    }

    if (current?.status === 'full' && (!isDefined(capacityMax) || taken < capacityMax)) {
        yield* db.update(session).set({ status: 'open' }).where(eq(session.id, sessionId));
    }
});

export const fillFreeSeats = Effect.fn('Core.fillFreeSeats')(function* (sessionId: string, capacityMax: number | null) {
    const gamePostService = yield* GamePostService;

    const free = isDefined(capacityMax) ? capacityMax - (yield* seatsTaken(sessionId)) : null;
    const promoted = yield* promoteWaitlisted(sessionId, free);
    yield* gamePostService.markStale(sessionId, 'list');
    yield* refreshFullness(sessionId, capacityMax);

    return promoted;
});

export const lockSession = Effect.fn('Core.lockSession')(function* (sessionId: string) {
    const db = yield* DbService;
    const [row] = yield* db
        .select({ status: session.status, capacityMax: session.capacityMax })
        .from(session)
        .where(eq(session.id, sessionId))
        .for('update');

    return Option.fromNullishOr(row).pipe(Option.filter(({ status }) => !isClosed(status)));
});

const setSignup = Effect.fn('Core.setSignup')(function* (
    sessionId: string,
    personId: string,
    choice: `${PollChoiceEnum}`,
    asksGoalkeeper: boolean
) {
    const db = yield* DbService;
    const locked = yield* lockSession(sessionId);

    if (Option.isNone(locked)) {
        return Option.none<PollAnswerOutcome>();
    }

    const { capacityMax } = locked.value;
    const [previous] = yield* db
        .select({ role: signup.role })
        .from(signup)
        .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, personId)));
    const keptRole = previous?.role === 'gk' && !(asksGoalkeeper && choice === 'in') ? 'gk' : 'field';
    const role = choice === 'gk' ? 'gk' : keptRole;
    const othersIn = yield* seatsTaken(sessionId, personId);
    const hasSeat = role === 'gk' || !isDefined(capacityMax) || othersIn < capacityMax;
    const seatedStatus = hasSeat ? 'in' : 'waitlisted';
    const status = choice === 'out' ? 'out' : seatedStatus;
    yield* writeSignup({ sessionId, personId, role, status });
    const promoted = yield* fillFreeSeats(sessionId, capacityMax);

    return Option.some<PollAnswerOutcome>({ sessionId, status, promoted });
});

interface Ballot {
    readonly pollId: string;
    readonly tgUserId: bigint;
    readonly sessionId: string;
    readonly choice: `${PollChoiceEnum}` | null;
}

const storeBallot = Effect.fn('Core.storeBallot')(function* ({ choice, ...ballot }: Ballot) {
    const db = yield* DbService;

    if (!isDefined(choice)) {
        yield* db.delete(pollVote).where(and(eq(pollVote.pollId, ballot.pollId), eq(pollVote.tgUserId, ballot.tgUserId)));

        return;
    }

    const answer = { choice: choice === 'out' ? 'no' : 'yes', votedAt: yield* DateTime.nowAsDate };
    yield* db
        .insert(pollVote)
        .values({ ...ballot, ...answer })
        .onConflictDoUpdate({ target: [pollVote.pollId, pollVote.tgUserId], set: answer });
});

export const applyPollAnswer = Effect.fn('Core.applyPollAnswer')(function* (input: {
    readonly pollId: string;
    readonly user: TelegramUserInterface;
    readonly optionIds: readonly number[];
}) {
    const telegramAccountService = yield* TelegramAccountService;

    const db = yield* DbService;
    const [poll] = yield* db
        .select({ sessionId: telegramPoll.sessionId, communityId: session.communityId, options: telegramPoll.options })
        .from(telegramPoll)
        .innerJoin(session, eq(session.id, telegramPoll.sessionId))
        .where(eq(telegramPoll.pollId, input.pollId));

    if (!isDefined(poll)) {
        return Option.none<PollAnswerOutcome>();
    }

    const personId = yield* telegramAccountService.syncMember(poll.communityId, input.user, 'active');
    const chosen = poll.options[input.optionIds[0] ?? -1];
    const choice = pollChoices.find(candidate => candidate === chosen) ?? 'out';

    return yield* db.transaction(() =>
        Effect.gen(function* () {
            const [game] = yield* db.select({ id: session.id }).from(session).where(eq(session.id, poll.sessionId)).for('update');

            if (!isDefined(game)) {
                return Option.none<PollAnswerOutcome>();
            }

            yield* storeBallot({
                pollId: input.pollId,
                tgUserId: input.user.id,
                sessionId: poll.sessionId,
                choice: isDefined(chosen) ? choice : null
            });

            return yield* setSignup(poll.sessionId, personId, choice, poll.options.includes('gk'));
        })
    );
});

export const rosterOf = Effect.fn('Core.rosterOf')(function* (sessionId: string) {
    const db = yield* DbService;
    const host = alias(person, 'host');

    return yield* db
        .select({
            personId: signup.personId,
            hostName: host.displayName,
            updatedAt: signup.updatedAt,
            displayName: person.displayName,
            role: signup.role,
            status: signup.status,
            isGuest: signup.isGuest,
            hostId: signup.guestOfPersonId
        })
        .from(signup)
        .innerJoin(person, eq(person.id, signup.personId))
        .leftJoin(host, eq(host.id, signup.guestOfPersonId))
        .where(eq(signup.sessionId, sessionId))
        .orderBy(asc(signup.createdAt), asc(signup.id));
});

// In the order they get a free place
export const queueOf = <Entry extends { readonly status: string; readonly updatedAt: Date }>(roster: readonly Entry[]) =>
    roster.filter(entry => entry.status === 'waitlisted').toSorted((left, right) => left.updatedAt.getTime() - right.updatedAt.getTime());

// The groups whose poll could not be closed because nothing may be written there
export const closePollsOf = Effect.fn('Core.closePollsOf')(function* (sessionId: string, approval: Approval | null) {
    const pollPostService = yield* PollPostService;

    const db = yield* DbService;
    const open = yield* db
        .select()
        .from(telegramPoll)
        .where(and(eq(telegramPoll.sessionId, sessionId), isNull(telegramPoll.closedAt)));
    const kept: boolean[] = [];

    for (const poll of open) {
        const outcome = yield* writeToChat({
            target: { chatId: poll.chatId, topicId: null },
            approval,
            content: { _tag: 'stop_poll', messageId: poll.messageId }
        }).pipe(
            Effect.as({ isSettled: true, isKept: false }),
            Effect.tapError(error => Effect.logWarning('[poll] not closed', error)),
            Effect.catchTags({
                ActionFailedError: () => Effect.succeed({ isSettled: false, isKept: true }),
                TelegramApiError: error => Effect.succeed({ isSettled: isSettledPoll(error.description), isKept: false })
            })
        );
        kept.push(outcome.isKept);

        if (outcome.isSettled) {
            const closedAt = yield* DateTime.nowAsDate;
            yield* db.update(telegramPoll).set({ closedAt }).where(eq(telegramPoll.pollId, poll.pollId));
        }
    }

    const chatIds = kept.includes(true) ? yield* pollPostService.chatsOf(sessionId) : [];
    return yield* pollPostService.titlesOfChats(chatIds.map(chatId => `${chatId}`));
});

export const requirePollClosed = Effect.fn('Core.requirePollClosed')(function* (sessionId: string, approval: Approval) {
    const pollPostService = yield* PollPostService;

    yield* closePollsOf(sessionId, approval);
    const open = yield* pollPostService.openOf(sessionId);

    if (Option.isSome(open)) {
        return yield* ActionFailedError.make({ failure: { code: 'poll_not_closed' } });
    }

    return sessionId;
});

// The games whose poll the gate kept open, as far as the time reached. Once the approver has the button, only a tap closes it
export const closeFinishedPolls = Effect.fn('Core.closeFinishedPolls')(function* (budgetMs: number) {
    const db = yield* DbService;
    const told = db
        .select({ id: pendingAction.id })
        .from(pendingAction)
        .where(
            and(
                eq(pendingAction.kind, 'close_poll'),
                notInArray(pendingAction.status, ['failed', 'expired']),
                sql`${pendingAction.payload} ->> 'sessionId' = ${session.id}::text`
            )
        );
    const games = yield* db
        .selectDistinct({ sessionId: telegramPoll.sessionId })
        .from(telegramPoll)
        .innerJoin(session, eq(session.id, telegramPoll.sessionId))
        .where(and(isNull(telegramPoll.closedAt), inArray(session.status, closedStatuses), notExists(told)))
        .orderBy(asc(telegramPoll.sessionId));
    const left: string[] = [];

    yield* Effect.gen(function* () {
        for (const { sessionId } of games) {
            const approval = yield* closureApproval(sessionId);
            const kept = yield* closePollsOf(sessionId, approval);
            left.push(...(isNotEmptyString(kept) ? [sessionId] : []));
        }
    }).pipe(Effect.timeoutOption(budgetMs));

    return left;
});

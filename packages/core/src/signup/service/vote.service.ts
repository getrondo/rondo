import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import {
    type SessionIdType,
    type PersonIdType,
    PollOptionsSchema,
    MembershipStatusEnum,
    PollChoiceEnum,
    SignupRoleEnum,
    SignupStatusEnum,
    VoteChoiceEnum
} from '@rondo/contracts';
import {
    requireStored,
    DbService,
    GamePostKindEnum,
    person,
    pollVote,
    processedUpdate,
    session,
    signup,
    signupEvent,
    sentPoll,
    telegramPoll
} from '@rondo/db';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { TelegramAccountService } from '../../person/service/telegram-account.service.ts';
import { primaryAccount } from '../../person/util/primary-account.util.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { latestVotes } from '../../post/util/latest-votes.util.ts';

import { SeatService } from './seat.service.ts';

import type { TelegramUserInterface } from '../../person/interface/telegram-user.interface.ts';
import type { PromotedPlayerInterface } from '../interface/promoted-player.interface.ts';

const validOptions = Schema.is(PollOptionsSchema);
const isChoice = Schema.is(Schema.Enum(PollChoiceEnum));

interface PollAnswerOutcome {
    readonly sessionId: SessionIdType;
    readonly status: SignupStatusEnum.IN | SignupStatusEnum.OUT | SignupStatusEnum.WAITLISTED;
    readonly promoted: readonly PromotedPlayerInterface[];
}

interface Ballot {
    readonly pollId: string;
    readonly tgUserId: bigint;
    readonly sessionId: SessionIdType;
    readonly choice: PollChoiceEnum | null;
}

export class VoteService extends Context.Service<VoteService>()('@rondo/core/VoteService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const telegramAccountService = yield* TelegramAccountService;
        const seatService = yield* SeatService;
        const gamePostService = yield* GamePostService;

        const writeSignup = Effect.fn('VoteService.writeSignup')(function* (input: {
            readonly sessionId: SessionIdType;
            readonly personId: PersonIdType;
            readonly role: SignupRoleEnum;
            readonly status: SignupStatusEnum.IN | SignupStatusEnum.OUT | SignupStatusEnum.WAITLISTED;
        }) {
            const [previous] = yield* db
                .select({ id: signup.id, status: signup.status, role: signup.role })
                .from(signup)
                .where(and(eq(signup.sessionId, input.sessionId), eq(signup.personId, input.personId)));

            // updatedAt orders the queue, but a repeated no still has to supersede a posted squad
            if (
                previous?.status === SignupStatusEnum.WAITLISTED &&
                input.status === SignupStatusEnum.WAITLISTED &&
                previous.role === input.role
            ) {
                return;
            }

            const [stored] = yield* db
                .insert(signup)
                .values(input)
                .onConflictDoUpdate({ target: [signup.sessionId, signup.personId], set: { role: input.role, status: input.status } })
                .returning({ id: signup.id });
            const signupId = yield* requireStored(stored?.id);

            if (previous?.status !== input.status) {
                yield* db.insert(signupEvent).values({
                    signupId,
                    fromStatus: previous?.status ?? null,
                    toStatus: input.status,
                    actorPersonId: input.personId
                });
            }
        });

        const setSignup = Effect.fn('VoteService.setSignup')(function* (
            sessionId: SessionIdType,
            personId: PersonIdType,
            { choice, asksGoalkeeper }: { readonly choice: PollChoiceEnum; readonly asksGoalkeeper: boolean }
        ) {
            const locked = yield* seatService.lockSession(sessionId);

            if (Option.isNone(locked)) {
                return Option.none<PollAnswerOutcome>();
            }

            const { capacityMax } = locked.value;
            const [previous] = yield* db
                .select({ role: signup.role })
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, personId)));
            const keptRole =
                previous?.role === SignupRoleEnum.GK && !(asksGoalkeeper && choice === PollChoiceEnum.IN)
                    ? SignupRoleEnum.GK
                    : SignupRoleEnum.FIELD;
            const role = choice === PollChoiceEnum.GK ? SignupRoleEnum.GK : keptRole;
            const othersIn = yield* seatService.taken(sessionId, personId);
            const hasSeat = role === SignupRoleEnum.GK || !isDefined(capacityMax) || othersIn < capacityMax;
            const seatedStatus = hasSeat ? SignupStatusEnum.IN : SignupStatusEnum.WAITLISTED;
            const status = choice === PollChoiceEnum.OUT ? SignupStatusEnum.OUT : seatedStatus;
            yield* writeSignup({ sessionId, personId, role, status });
            const promoted = yield* seatService.fill(sessionId, capacityMax);

            return Option.some<PollAnswerOutcome>({ sessionId, status, promoted });
        });

        const storeBallot = Effect.fn('VoteService.storeBallot')(function* ({ choice, ...ballot }: Ballot) {
            if (!isDefined(choice)) {
                yield* db.delete(pollVote).where(and(eq(pollVote.pollId, ballot.pollId), eq(pollVote.tgUserId, ballot.tgUserId)));

                return;
            }

            const answer = {
                choice: choice === PollChoiceEnum.OUT ? VoteChoiceEnum.NO : VoteChoiceEnum.YES,
                votedAt: yield* DateTime.nowAsDate
            };
            yield* db
                .insert(pollVote)
                .values({ ...ballot, ...answer })
                .onConflictDoUpdate({ target: [pollVote.pollId, pollVote.tgUserId], set: answer });
        });

        const applyAnswer = Effect.fn('VoteService.applyAnswer')(function* (input: {
            readonly pollId: string;
            readonly user: TelegramUserInterface;
            readonly updateId?: number;
            readonly optionIds: readonly number[];
        }) {
            const [poll] = yield* db
                .select({ sessionId: telegramPoll.sessionId, communityId: session.communityId, options: telegramPoll.options })
                .from(telegramPoll)
                .innerJoin(session, eq(session.id, telegramPoll.sessionId))
                .where(and(eq(telegramPoll.pollId, input.pollId), sentPoll));

            if (!isDefined(poll)) {
                return Option.none<PollAnswerOutcome>();
            }

            const personId = yield* telegramAccountService.syncMember(poll.communityId, input.user, MembershipStatusEnum.ACTIVE);
            // A corrupt slot must not renumber the votes after it
            if (!validOptions(poll.options)) {
                yield* Effect.logWarning('poll_options_invalid', { sessionId: poll.sessionId });
            }
            const chosen = poll.options[input.optionIds[0] ?? -1];
            const choice = isChoice(chosen) ? chosen : PollChoiceEnum.OUT;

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

                    const outcome = yield* setSignup(poll.sessionId, personId, {
                        choice,
                        asksGoalkeeper: poll.options.includes(PollChoiceEnum.GK)
                    });
                    if (isDefined(input.updateId) && Option.isSome(outcome) && isNotEmptyArray(outcome.value.promoted)) {
                        yield* db
                            .update(processedUpdate)
                            .set({ promotedPersonIds: outcome.value.promoted.map(player => player.personId) })
                            .where(and(eq(processedUpdate.updateId, input.updateId), isNull(processedUpdate.promotedPersonIds)));
                    }

                    return outcome;
                })
            );
        });

        const resumePromotion = Effect.fn('VoteService.resumePromotion')(function* (pollId: string, ids: readonly PersonIdType[]) {
            const [poll] = yield* db
                .select({ sessionId: telegramPoll.sessionId })
                .from(telegramPoll)
                .where(eq(telegramPoll.pollId, pollId));
            if (!isDefined(poll)) {
                return Option.none<Pick<PollAnswerOutcome, 'sessionId' | 'promoted'>>();
            }

            // The first attempt may have committed the vote but lost its list refresh
            yield* gamePostService.markStale(poll.sessionId, GamePostKindEnum.LIST);
            if (isEmptyArray(ids)) {
                return Option.none<Pick<PollAnswerOutcome, 'sessionId' | 'promoted'>>();
            }

            const account = primaryAccount(db, poll.sessionId);
            const promoted = yield* db
                .select({ personId: signup.personId, displayName: person.displayName, tgUserId: account.tgUserId })
                .from(signup)
                .innerJoin(person, eq(person.id, signup.personId))
                .leftJoin(account, eq(account.personId, signup.personId))
                .where(
                    and(
                        eq(signup.sessionId, poll.sessionId),
                        eq(signup.status, SignupStatusEnum.IN),
                        inArray(signup.personId, ids),
                        isNull(person.anonymizedAt)
                    )
                );

            return Option.some({ sessionId: poll.sessionId, promoted });
        });

        const signedUp = Effect.fn('VoteService.signedUp')(function* (sessionId: SessionIdType) {
            const vote = latestVotes(db);

            return yield* db
                .select({ personId: person.id, displayName: person.displayName, votedAt: vote.votedAt })
                .from(vote)
                .innerJoin(person, eq(person.id, vote.personId))
                .where(and(eq(vote.sessionId, sessionId), eq(vote.choice, VoteChoiceEnum.YES)))
                .orderBy(asc(vote.votedAt));
        });

        return { applyAnswer, resumePromotion, signedUp };
    })
}) {
    static readonly layer = Layer.effect(VoteService, VoteService.make);
}

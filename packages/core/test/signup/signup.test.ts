import { expect, layer } from '@effect/vitest';
import { SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, session, signup, telegramPoll } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { SessionService } from '../../src/session/service/session.service.ts';
import { PollService } from '../../src/signup/service/poll.service.ts';
import { SeatService } from '../../src/signup/service/seat.service.ts';
import { SignupService } from '../../src/signup/service/signup.service.ts';
import { VoteService } from '../../src/signup/service/vote.service.ts';
import { queueOf } from '../../src/signup/util/queue-of.util.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig, seedGame } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';

const user = (id: number) => ({ id: BigInt(id), firstName: `Player${id}` });

layer(CoreTestLayer, { timeout: 60_000 })('sign-ups through the bot poll', it => {
    it.effect('waitlists over capacity and promotes the first waiting player when a seat frees up', () =>
        recordTelegram(function* ({ recorder }) {
            const pollService = yield* PollService;
            const voteService = yield* VoteService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('signup-fc'));
            yield* linkGroup(communityId, { chatId: -100_123 });
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-04',
                localTime: '19:30',
                venueId: null,
                capacityMax: 2,
                title: null,
                actorPersonId: null
            });
            yield* pollService.publish({
                communityId,
                group: { chatId: -100_123n, topicId: null },
                approval: ownerApproval,
                note: null,
                approvedSummary: null,
                prepare: Effect.succeed(sessionId),
                settle: () => Effect.void
            });
            const [poll] = yield* db
                .select({ pollId: telegramPoll.pollId })
                .from(telegramPoll)
                .where(eq(telegramPoll.sessionId, sessionId));
            const pollId = poll?.pollId ?? '';
            const answer = (id: number, option: number) => voteService.applyAnswer({ pollId, user: user(id), optionIds: [option] });

            const first = yield* answer(1, 0);
            yield* answer(2, 0);
            yield* db
                .insert(telegramPoll)
                .values({ pollId: 'older', chatId: -100_123n, messageId: 1, sessionId, options: ['in', 'gk', 'out'] });
            const keeper = yield* voteService.applyAnswer({ pollId: 'older', user: user(4), optionIds: [1] });
            const kept = yield* answer(4, 0);
            const refused = yield* voteService.applyAnswer({ pollId: 'older', user: user(5), optionIds: [2] });
            const third = yield* answer(3, 0);
            const [full] = yield* db.select({ status: session.status }).from(session).where(eq(session.id, sessionId));
            const leaving = yield* answer(1, 1);
            const statuses = yield* db
                .select({ status: signup.status, role: signup.role })
                .from(signup)
                .where(eq(signup.sessionId, sessionId));

            expect(recorder.calls.find(call => call.method === 'sendPoll')?.payload).toMatchObject({
                chat_id: -100_123,
                is_anonymous: false
            });
            expect(first.pipe(Option.map(value => value.status))).toEqual(Option.some('in'));
            expect(keeper.pipe(Option.map(value => value.status))).toEqual(Option.some('in'));
            expect(kept.pipe(Option.map(value => value.status))).toEqual(Option.some('in'));
            expect(statuses.filter(row => Object.is(row.role, 'gk'))).toHaveLength(1);
            expect(refused.pipe(Option.map(value => value.status))).toEqual(Option.some('out'));
            expect(third.pipe(Option.map(value => value.status))).toEqual(Option.some('waitlisted'));
            expect(full?.status).toBe('full');
            expect(leaving.pipe(Option.map(value => value.promoted.map(player => player.displayName)))).toEqual(Option.some(['Player3']));
            const field = statuses.filter(row => Object.is(row.role, 'field'));
            expect(field.map(row => row.status).toSorted()).toEqual(['in', 'in', 'out', 'out']);
        })
    );

    it.effect('keeps a repeated yes in place and queues a returning field player last', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const voteService = yield* VoteService;
            const seatService = yield* SeatService;
            const db = yield* DbService;
            const game = yield* seedGame('signup-repeat', 1);
            const { sessionId } = game;
            const pollId = 'repeat';
            yield* db.insert(telegramPoll).values({ pollId, chatId: -21n, messageId: 1, sessionId, options: ['in', 'gk', 'out'] });
            const answer = (id: number, option = 0) => voteService.applyAnswer({ pollId, user: user(id), optionIds: [option] });
            const waiting = seatService.roster(sessionId).pipe(Effect.map(queueOf));
            const names = waiting.pipe(Effect.map(rows => rows.map(row => row.displayName)));

            yield* answer(71);
            yield* answer(72);
            yield* answer(73);
            yield* answer(72);
            const repeated = yield* waiting;
            expect(repeated.map(row => row.displayName)).toEqual(['Player72', 'Player73']);
            const [first] = repeated;
            yield* signupService.join({ ...game, actorPersonId: null }, [requiredId(first?.personId)]);
            const joined = yield* names;
            expect(joined).toEqual(['Player72', 'Player73']);
            yield* answer(72, 2);
            yield* answer(72);
            const returned = yield* names;
            expect(returned).toEqual(['Player73', 'Player72']);
            yield* answer(73, 1);
            const afterKeeper = yield* names;
            expect(afterKeeper).toEqual(['Player72']);
            yield* answer(73);
            yield* answer(72);
            const leaving = yield* answer(71, 2);
            expect(Option.getOrNull(leaving)?.promoted.map(player => player.displayName)).toEqual(['Player72']);
        })
    );

    it.effect('ignores answers to polls the bot does not know', () =>
        recordTelegram(function* () {
            const voteService = yield* VoteService;

            const outcome = yield* voteService.applyAnswer({ pollId: 'unknown', user: user(9), optionIds: [0] });

            expect(Option.isNone(outcome)).toBe(true);
        })
    );

    it.effect('gives the last seat to one of two votes and refuses votes after the game', () =>
        recordTelegram(function* () {
            const voteService = yield* VoteService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('signup-race-fc'));
            yield* linkGroup(communityId, { chatId: -100_123 });
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-05',
                localTime: '19:30',
                venueId: null,
                capacityMax: 1,
                title: null,
                actorPersonId: null
            });
            yield* db.insert(telegramPoll).values({ pollId: 'race', chatId: -1n, messageId: 1, sessionId, options: ['in', 'gk', 'out'] });
            const answer = (id: number) => voteService.applyAnswer({ pollId: 'race', user: user(id), optionIds: [0] });
            yield* Effect.all([answer(21), answer(22)], { concurrency: 'unbounded' });
            const statuses = yield* db.select({ status: signup.status }).from(signup).where(eq(signup.sessionId, sessionId));
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            const late = yield* answer(23);

            expect(statuses.map(row => row.status).toSorted()).toEqual(['in', 'waitlisted']);
            expect(Option.isNone(late)).toBe(true);
        })
    );

    it.effect('rolls back every domain write of a failed transaction', () =>
        recordTelegram(function* () {
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('rollback-fc'));
            yield* linkGroup(communityId, { chatId: -100_123 });
            yield* Effect.exit(
                db.transaction(() =>
                    sessionService
                        .create({
                            communityId,
                            timezone: 'Europe/Vienna',
                            localDate: '2026-12-06',
                            localTime: '19:30',
                            venueId: null,
                            capacityMax: null,
                            title: null,
                            actorPersonId: null
                        })
                        .pipe(Effect.andThen(Effect.fail('boom')))
                )
            );
            const rows = yield* db.select().from(session).where(eq(session.communityId, communityId));

            expect(rows).toEqual([]);
        })
    );
});

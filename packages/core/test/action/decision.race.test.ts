import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { SessionIdSchema, type ActionIdType, type SessionIdType, type CommunityIdType, type ActionSchema } from '@rondo/contracts';
import { DbService, pendingAction, pollForward, session, signup, telegramPoll } from '@rondo/db';
import { makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Random from 'effect/Random';
import * as Schema from 'effect/Schema';

import { ActionSummaryService } from '../../src/action/service/action-summary.service.ts';
import { DecisionService } from '../../src/action/service/decision.service.ts';
import { ProposalService } from '../../src/action/service/proposal.service.ts';
import { SessionDeletionService } from '../../src/schedule/service/session-deletion.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { PollAudienceService } from '../../src/signup/service/poll-audience.service.ts';
import { VoteService } from '../../src/signup/service/vote.service.ts';
import { LocalPostgresLayer, raceDatabaseUrl, linkGroup, seedCommunity, seedConfig } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';

const gameDate = DateTime.now.pipe(Effect.map(now => DateTime.formatIsoDate(DateTime.add(now, { days: 30 }))));
const racers = 8;
const rounds = 12;
const retryToken = '00000000-0000-4000-8000-000000000003';
const withoutPostgres = isEmptyString(raceDatabaseUrl);
const withoutGroup = (id: CommunityIdType) =>
    Effect.succeed({ communityId: id, timezone: 'Europe/Vienna', group: Option.none(), groupLocale: 'uk' as const, actorPersonId: null });
const confirmAll = Effect.fn('test.confirmAll')(function* (actionIds: readonly ActionIdType[]) {
    const decisionService = yield* DecisionService;

    return yield* Effect.all(
        Array.from(actionIds, actionId => decisionService.decide({ actionId, tgUserId: 42n, confirm: true, context: withoutGroup })),
        { concurrency: 'unbounded' }
    );
});
const menuGame = Effect.fn('test.menuGame')(function* (communityId: CommunityIdType, localTime: string) {
    const proposalService = yield* ProposalService;
    const decisionService = yield* DecisionService;

    const db = yield* DbService;
    const action: typeof ActionSchema.Type = {
        _tag: 'create_session',
        localDate: yield* gameDate,
        localTime,
        venueId: null,
        capacityMax: 14,
        title: null,
        announce: false
    };
    const actionId = yield* proposalService.propose({ communityId, tgUserId: 42n, action, summary: 'menu game' });
    yield* decisionService.decide({ actionId, tgUserId: 42n, confirm: true, context: withoutGroup });
    const [row] = yield* db.select({ result: pendingAction.result }).from(pendingAction).where(eq(pendingAction.id, actionId));

    const { sessionId } = yield* Schema.decodeUnknownEffect(Schema.Struct({ sessionId: SessionIdSchema }))(row?.result);
    return sessionId;
});

const postgresLayer = LocalPostgresLayer(raceDatabaseUrl);

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const forwardRace = Effect.fn('test.forwardRace')(function* (
        sessionId: SessionIdType,
        target: { readonly chatId: bigint; readonly topicId: null },
        resend: string | null
    ) {
        const pollAudienceService = yield* PollAudienceService;

        const outcomes = yield* Effect.all(
            Array.from({ length: 8 }, () =>
                pollAudienceService.forward(sessionId, target, { resend, approval: ownerApproval }).pipe(Effect.exit)
            ),
            { concurrency: 'unbounded' }
        );
        const forwards = recorder.calls.filter(call => call.method === 'forwardMessage' && call.payload.chat_id === Number(target.chatId));

        return { sent: outcomes.filter(outcome => outcome._tag === 'Success').length, forwards: forwards.length };
    });

    return { recorder, forwardRace };
});

layer(postgresLayer, { timeout: 120_000, excludeTestServices: true })('admin action races on a real Postgres', it => {
    it.effect.skipIf(withoutPostgres)('creates one game when ✅ is tapped many times at once', () =>
        record(function* () {
            const actionSummaryService = yield* ActionSummaryService;
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId } = yield* seedCommunity(seedConfig(`race-ok-${base}`));
            const action: typeof ActionSchema.Type = {
                _tag: 'create_session',
                localDate: yield* gameDate,
                localTime: '19:00',
                venueId: null,
                capacityMax: 14,
                title: null,
                announce: false
            };
            const summary = yield* actionSummaryService.describe(action, 'uk', communityId);
            const actionId = yield* proposalService.propose({ communityId, tgUserId: 42n, action, summary });
            const outcomes = yield* confirmAll(Array.from({ length: racers }, () => actionId));
            const games = yield* db.select().from(session).where(eq(session.communityId, communityId));

            expect(outcomes.filter(outcome => outcome._tag === 'done')).toHaveLength(1);
            expect(games).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('either counts the player vote or deletes the game in every race', () =>
        record(function* () {
            const sessionDeletionService = yield* SessionDeletionService;
            const voteService = yield* VoteService;
            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId } = yield* seedCommunity(seedConfig(`race-delete-${base}`));
            yield* linkGroup(communityId, { chatId: -1 });
            const outcomes = yield* Effect.all(
                Array.from({ length: rounds }, (_, round) =>
                    Effect.gen(function* () {
                        const sessionId = yield* menuGame(communityId, `${10 + round}:00`);
                        const pollId = `race-delete-${base}-${round}`;
                        yield* db
                            .insert(telegramPoll)
                            .values({ pollId, chatId: -1n, messageId: round + 1, sessionId, options: ['in', 'out'] });
                        const [voted, deleted] = yield* Effect.all(
                            [
                                voteService.applyAnswer({
                                    pollId,
                                    user: { id: BigInt(9_100_000 + round), firstName: 'Player' },
                                    optionIds: [0]
                                }),
                                sessionDeletionService
                                    .deleteGame({
                                        communityId,
                                        sessionId,
                                        today: yield* DateTime.now.pipe(Effect.map(DateTime.formatIsoDate)),
                                        actorPersonId: null,
                                        approval: { ...ownerApproval, closes: { pollIds: [pollId], chatIds: ['-1'] } }
                                    })
                                    .pipe(Effect.exit)
                            ],
                            { concurrency: 'unbounded' }
                        );
                        const kept = yield* db.select({ id: session.id }).from(session).where(eq(session.id, sessionId));
                        const signups = yield* db.select({ id: signup.id }).from(signup).where(eq(signup.sessionId, sessionId));

                        return {
                            counted: Option.isSome(voted),
                            deleted: deleted._tag === 'Success',
                            kept: kept.length,
                            signups: signups.length
                        };
                    })
                ),
                { concurrency: 'unbounded' }
            );

            for (const outcome of outcomes) {
                expect(outcome.deleted).toBe(!outcome.counted);
                expect(outcome.kept).toBe(Number(outcome.counted));
                expect(outcome.signups).toBe(Number(outcome.counted));
            }
        })
    );

    it.effect.skipIf(withoutPostgres)('creates one game when two admins confirm the same game at once', () =>
        record(function* () {
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId } = yield* seedCommunity(seedConfig(`race-same-${base}`));
            const action: typeof ActionSchema.Type = {
                _tag: 'create_session',
                localDate: yield* gameDate,
                localTime: '19:00',
                venueId: null,
                capacityMax: 14,
                title: null,
                announce: false
            };
            const actionIds = yield* Effect.all(
                Array.from({ length: 6 }, () => proposalService.propose({ communityId, tgUserId: 42n, action, summary: 'same game' })),
                { concurrency: 1 }
            );
            const outcomes = yield* confirmAll(actionIds);
            const games = yield* db.select().from(session).where(eq(session.communityId, communityId));

            expect(games).toHaveLength(1);
            expect(outcomes.filter(outcome => outcome._tag === 'done')).toHaveLength(1);
            expect(outcomes.filter(outcome => outcome._tag === 'failed' && outcome.failure.code === 'game_exists')).toHaveLength(5);
        })
    );

    it.effect.skipIf(withoutPostgres)('forwards a poll to a group once when it is sent many times at once', () =>
        record(function* ({ forwardRace }) {
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId } = yield* seedCommunity(seedConfig(`race-forward-${base}`));
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                title: null,
                actorPersonId: null,
                venueId: null,
                capacityMax: 14,
                localDate: yield* gameDate,
                localTime: '19:00'
            });
            const pollId = `race-forward-${base}`;
            const target = { chatId: -9_400_000n - BigInt(base), topicId: null };
            yield* linkGroup(communityId, { chatId: Number(target.chatId) });
            yield* db.insert(telegramPoll).values({ pollId, chatId: -1n, messageId: 1, sessionId, options: ['in', 'out'] });
            expect(yield* forwardRace(sessionId, target, null)).toEqual({ sent: 1, forwards: 1 });
        })
    );

    it.effect.skipIf(withoutPostgres)('stops the poll once when two deletes of one game run at the same time', () =>
        record(function* ({ recorder }) {
            const sessionDeletionService = yield* SessionDeletionService;
            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId } = yield* seedCommunity(seedConfig(`race-delete-twice-${base}`));
            yield* linkGroup(communityId, { chatId: -2 });
            const sessionId = yield* menuGame(communityId, '19:00');
            const today = yield* DateTime.now.pipe(Effect.map(DateTime.formatIsoDate));
            const messageId = yield* Random.nextIntBetween(1_000_000, 2_000_000_000);
            const pollId = `race-twice-${base}`;
            const approval = { ...ownerApproval, closes: { pollIds: [pollId], chatIds: ['-2'] } };
            yield* db.insert(telegramPoll).values({ pollId, chatId: -2n, messageId, sessionId, options: ['in', 'out'] });
            const outcomes = yield* Effect.all(
                Array.from({ length: 4 }, () =>
                    sessionDeletionService.deleteGame({ communityId, sessionId, today, actorPersonId: null, approval }).pipe(Effect.exit)
                ),
                { concurrency: 'unbounded' }
            );
            const stops = recorder.calls.filter(call => call.method === 'stopPoll' && call.payload.message_id === messageId);

            expect(outcomes.filter(outcome => outcome._tag === 'Success')).toHaveLength(1);
            expect(stops).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('sends a retried forward once when its button is tapped many times at once', () =>
        record(function* ({ forwardRace }) {
            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId } = yield* seedCommunity(seedConfig(`race-resend-${base}`));
            const sessionId = yield* menuGame(communityId, '20:00');
            const pollId = `race-resend-${base}`;
            const target = { chatId: -9_500_000n - BigInt(base), topicId: null };
            yield* linkGroup(communityId, { chatId: Number(target.chatId) });
            yield* db.insert(telegramPoll).values({ pollId, chatId: -1n, messageId: 1, sessionId, options: ['in', 'out'] });
            yield* db.insert(pollForward).values({ pollId, chatId: target.chatId, token: retryToken });
            expect(yield* forwardRace(sessionId, target, retryToken)).toEqual({ sent: 1, forwards: 1 });
        })
    );
});

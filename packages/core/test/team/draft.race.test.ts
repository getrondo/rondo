import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { LocaleEnum, MembershipStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requireStored, DbService, lineupDelivery, signup, teamDraft, telegramPoll, LineupDeliveryStatusEnum } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';
import * as Random from 'effect/Random';

import {
    TelegramAccountService,
    SignupService,
    VoteService,
    SeatService,
    LineupPlanService,
    LineupPublishService,
    TeamDraftService,
    TeamScheduleService,
    swapPlayers
} from '../../src/index.ts';
import { LocalPostgresLayer, raceDatabaseUrl, linkGroup, seedGame } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';

const proposalTime = new Date('2026-12-04T17:30:00Z');
const kickoff = new Date('2026-12-04T18:30:00Z');
const changedAt = new Date(proposalTime.getTime() + 330_000);
const noticeTime = new Date(proposalTime.getTime() + 360_000);

const racers = 8;
const withoutPostgres = isEmptyString(raceDatabaseUrl);

const gameWithPlayers = Effect.fn('test.gameWithPlayers')(function* (slug: string, base: number) {
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const { communityId, sessionId } = yield* seedGame(`${slug}-${base}`);

    for (let index = 0; index < 12; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            communityId,
            { id: BigInt(base + index), firstName: `Race${index}` },
            MembershipStatusEnum.ACTIVE
        );
        yield* db.insert(signup).values({ sessionId, personId, status: SignupStatusEnum.IN });
    }

    return { communityId, sessionId };
});

const plannedGame = Effect.fn('test.plannedGame')(function* (slug: string) {
    const teamDraftService = yield* TeamDraftService;
    const lineupPlanService = yield* LineupPlanService;
    const lineupPublishService = yield* LineupPublishService;

    const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
    const game = yield* gameWithPlayers(slug, base);
    const { row } = yield* teamDraftService.open(game.communityId, game.sessionId, null);
    const raceChat = -9_600_000n - BigInt(base);
    yield* linkGroup(game.communityId, { chatId: Number(raceChat) });
    const input = {
        ...game,
        locale: LocaleEnum.UK,
        actorPersonId: null,
        approval: ownerApproval,
        privateChatId: null,
        fallback: Option.some({ chatId: raceChat, topicId: null })
    };
    const plan = yield* lineupPlanService.plan(input);

    return {
        ...game,
        raceChat,
        input,
        publish: lineupPublishService.publish({ ...input, version: row.version, fingerprint: plan.fingerprint })
    };
});

const postgresLayer = LocalPostgresLayer(raceDatabaseUrl);

layer(postgresLayer, { timeout: 120_000, excludeTestServices: true })('team drafts on a real Postgres', it => {
    it.effect.skipIf(withoutPostgres)('lets a vote finish while the team editor adds a guest', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const drafts = yield* TeamDraftService;
            const seats = yield* SeatService;
            const votes = yield* VoteService;
            const signups = yield* SignupService;
            const pair = Effect.fn('test.editorAndVote')(function* () {
                const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
                const game = yield* gameWithPlayers('editor-vote', base);
                const { sessionId, communityId } = game;
                const { row } = yield* drafts.open(communityId, sessionId, null);
                yield* db
                    .insert(telegramPoll)
                    .values({ sessionId, pollId: sessionId, chatId: -BigInt(base), messageId: 1, options: ['in', 'out'] });
                const editing = yield* Deferred.make<boolean>();
                const voting = yield* Deferred.make<boolean>();
                // Start each write only once both transactions hold their first row
                const edit = drafts.change({ sessionId, version: row.version, key: 'guest', actorPersonId: null }, state =>
                    Deferred.succeed(editing, true).pipe(
                        Effect.andThen(Deferred.await(voting)),
                        Effect.andThen(
                            signups.addGuests({ ...game, actorPersonId: null }, { hostPersonId: null, count: 1, name: 'Guest' })
                        ),
                        Effect.as(state)
                    )
                );
                const vote = db.transaction(() =>
                    seats.lockSession(sessionId).pipe(
                        Effect.andThen(Deferred.succeed(voting, true)),
                        Effect.andThen(Deferred.await(editing)),
                        Effect.andThen(
                            votes.applyAnswer({
                                pollId: sessionId,
                                user: { id: BigInt(base + 12), firstName: 'Voter' },
                                optionIds: [0]
                            })
                        )
                    )
                );
                yield* Effect.all([edit, vote], { concurrency: 2 });
                return yield* seats.taken(sessionId);
            });
            const counts = yield* Effect.all(
                Array.from({ length: racers }, () => pair()),
                { concurrency: 4 }
            );
            expect(counts).toEqual(Array.from({ length: racers }, () => 14));
        })
    );

    it.effect.skipIf(withoutPostgres)('lets one of two admins win a change of the same version and tells the other', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;

            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId, sessionId } = yield* gameWithPlayers('race-draft', base);
            const opened = yield* Effect.all(
                Array.from({ length: racers }, () => teamDraftService.open(communityId, sessionId, null)),
                { concurrency: 'unbounded' }
            );
            const [row] = opened.map(entry => entry.row);
            const first = yield* requireStored(row?.state.teams[0]?.[0]);
            const second = yield* requireStored(row?.state.teams[1]?.[0]);
            const changes = yield* Effect.all(
                Array.from({ length: racers }, (_entry, admin) =>
                    teamDraftService.change({ sessionId, version: row?.version ?? 0, key: `${admin}:w`, actorPersonId: null }, state =>
                        Effect.succeed(swapPlayers(state, first, second))
                    )
                ),
                { concurrency: 'unbounded' }
            );

            expect(new Set(opened.map(entry => entry.row.version)).size).toBe(1);
            expect(changes.filter(change => change._tag === 'changed')).toHaveLength(1);
            expect(changes.filter(change => change._tag === 'stale')).toHaveLength(racers - 1);
        })
    );

    it.effect.skipIf(withoutPostgres)(
        'posts one line-up when ✅ is tapped many times at once and claims each proposal and notice once',
        () =>
            recordTelegram(function* ({ recorder }) {
                const teamScheduleService = yield* TeamScheduleService;
                const db = yield* DbService;
                const { sessionId, raceChat, publish } = yield* plannedGame('race-post');
                const now = proposalTime;
                const results = yield* Effect.all(
                    Array.from({ length: racers }, () => publish.pipe(Effect.result)),
                    { concurrency: 'unbounded' }
                );
                const posts = yield* db
                    .select()
                    .from(lineupDelivery)
                    .where(and(eq(lineupDelivery.sessionId, sessionId), eq(lineupDelivery.status, LineupDeliveryStatusEnum.SENT)));
                const proposals = yield* Effect.all(
                    Array.from({ length: racers }, () => teamScheduleService.claimProposal(sessionId, now)),
                    { concurrency: 'unbounded' }
                );
                yield* db.update(teamDraft).set({ changedAt }).where(eq(teamDraft.sessionId, sessionId));
                const notices = yield* Effect.all(
                    Array.from({ length: racers }, () => teamScheduleService.claimNotice(sessionId, noticeTime, kickoff)),
                    { concurrency: 'unbounded' }
                );

                expect(
                    results
                        .flatMap(result =>
                            result._tag === 'Success' ? result.success.deliveries.map(delivery => delivery.status) : ['changed']
                        )
                        .toSorted()
                ).toEqual([...Array.from({ length: racers - 1 }, () => 'changed'), 'sent']);
                expect(posts).toHaveLength(1);
                expect(
                    recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === Number(raceChat))
                ).toHaveLength(1);
                expect(proposals.filter(Boolean)).toHaveLength(1);
                expect(notices.filter(Boolean)).toHaveLength(1);
            })
    );

    it.effect.skipIf(withoutPostgres)('leaves the community lock free during a send, and the claim alone keeps the line-up single', () =>
        recordTelegram(function* ({ recorder }) {
            const lineupPlanService = yield* LineupPlanService;
            const lineupPublishService = yield* LineupPublishService;
            const telegram = yield* TelegramService;
            const { communityId, raceChat, input, publish } = yield* plannedGame('race-unlocked');
            const started = yield* Deferred.make<boolean>();
            const release = yield* Deferred.make<boolean>();
            const sending = yield* Effect.forkChild(
                publish.pipe(
                    Effect.provideService(TelegramService, {
                        ...telegram,
                        call: (method, request) =>
                            Deferred.succeed(started, true).pipe(
                                Effect.andThen(Deferred.await(release)),
                                Effect.andThen(telegram.call(method, request))
                            )
                    })
                )
            );
            yield* Deferred.await(started);
            const db = yield* DbService;
            const locked = yield* db.withCommunityLock({ id: communityId }, Effect.succeed('free')).pipe(Effect.timeoutOption('2 seconds'));
            const others = yield* Effect.all(
                Array.from({ length: racers }, () => publish.pipe(Effect.timeout('5 seconds'), Effect.result)),
                { concurrency: 'unbounded' }
            );
            const during = yield* lineupPlanService.plan(input);
            const late = yield* lineupPublishService
                .publish({ ...input, version: during.version, fingerprint: during.fingerprint })
                .pipe(Effect.timeoutOption('2 seconds'));
            yield* Deferred.succeed(release, true);
            const published = yield* Fiber.join(sending);

            expect(locked).toEqual(Option.some('free'));
            expect(others.every(result => result._tag === 'Failure')).toBe(true);
            expect(late.pipe(Option.map(result => result.deliveries.map(entry => entry.status)))).toEqual(Option.some(['busy']));
            expect(published.deliveries.map(entry => entry.status)).toEqual(['sent']);
            expect(recorder.calls.filter(call => call.payload.chat_id === Number(raceChat))).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('commits a roster change only together with the draft change that won', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const signupService = yield* SignupService;
            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId, sessionId } = yield* gameWithPlayers('race-roster', base);
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);
            const players = row.state.teams.flat();
            const changes = yield* Effect.all(
                Array.from({ length: racers }, (_entry, admin) =>
                    teamDraftService.change({ sessionId, version: row.version, key: `${admin}:R`, actorPersonId: null }, state =>
                        signupService
                            .remove(
                                { communityId, sessionId, actorPersonId: null },
                                { personId: Option.getOrThrow(Option.fromNullishOr(players[admin])), withGuests: false, isNoShow: false }
                            )
                            .pipe(Effect.as({ ...state }))
                    )
                ),
                { concurrency: 'unbounded' }
            );
            const out = yield* db
                .select({ personId: signup.personId })
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.status, SignupStatusEnum.OUT)));

            expect(changes.filter(change => change._tag === 'changed')).toHaveLength(1);
            expect(out).toHaveLength(1);
        })
    );
});

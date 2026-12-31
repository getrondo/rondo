import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { DbService, lineupDelivery, signup, teamDraft } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';

import { TelegramAccountService } from '../src/person/service/telegram-account.service.ts';
import { SignupService } from '../src/signup/service/signup.service.ts';
import { swapPlayers } from '../src/teams/draft-state';
import { planLineup } from '../src/teams/lineup-plan';
import { publishLineup } from '../src/teams/publish-lineup';
import { changeDraft, openDraft } from '../src/teams/team-draft.service';
import { claimNotice, claimProposal } from '../src/teams/team-schedule';
import { LocalPostgresLayer } from '../src/testing.ts';
import { ownerApproval } from '../src/testing/constant/owner-approval.constant.ts';
import { raceDatabaseUrl } from '../src/testing/constant/race-database-url.constant.ts';
import { linkGroup } from '../src/testing/util/link-group.util.ts';
import { seedGame } from '../src/testing/util/seed-game.util.ts';

const racers = 8;
const withoutPostgres = isEmptyString(raceDatabaseUrl);

const gameWithPlayers = Effect.fn('test.gameWithPlayers')(function* (slug: string, base: number) {
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const { communityId, sessionId } = yield* seedGame(`${slug}-${performance.now()}`);

    for (let index = 0; index < 12; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            communityId,
            { id: BigInt(base + index), firstName: `Race${index}` },
            'active'
        );
        yield* db.insert(signup).values({ sessionId, personId, status: 'in' });
    }

    return { communityId, sessionId };
});

const plannedGame = Effect.fn('test.plannedGame')(function* (slug: string, offset: number) {
    const game = yield* gameWithPlayers(slug, Math.floor(performance.now()) * 100 + offset);
    const { row } = yield* openDraft(game.communityId, game.sessionId, null);
    const raceChat = -9_600_000n - BigInt(Math.floor(performance.now()));
    yield* linkGroup(game.communityId, { chatId: Number(raceChat) });
    const input = {
        ...game,
        locale: 'uk' as const,
        actorPersonId: null,
        approval: ownerApproval,
        privateChatId: null,
        fallback: Option.some({ chatId: raceChat, topicId: null })
    };
    const plan = yield* planLineup(input);

    return { ...game, raceChat, input, publish: publishLineup({ ...input, version: row.version, fingerprint: plan.fingerprint }) };
});

const postgresLayer = LocalPostgresLayer(raceDatabaseUrl);

layer(postgresLayer, { timeout: 120_000, excludeTestServices: true })('team drafts on a real Postgres', it => {
    it.effect.skipIf(withoutPostgres)('lets one of two admins win a change of the same version and tells the other', () =>
        recordTelegram(function* () {
            const { communityId, sessionId } = yield* gameWithPlayers('race-draft', Math.floor(performance.now()) * 100);
            const opened = yield* Effect.all(
                Array.from({ length: racers }, () => openDraft(communityId, sessionId, null)),
                { concurrency: 'unbounded' }
            );
            const [row] = opened.map(entry => entry.row);
            const [first = '', second = ''] = [row?.state.teams[0]?.[0], row?.state.teams[1]?.[0]];
            const changes = yield* Effect.all(
                Array.from({ length: racers }, (_entry, admin) =>
                    changeDraft({ sessionId, version: row?.version ?? 0, key: `${admin}:w`, actorPersonId: null }, state =>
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
                const db = yield* DbService;
                const { sessionId, raceChat, publish } = yield* plannedGame('race-post', 50);
                const now = new Date('2026-12-04T17:30:00Z');
                const results = yield* Effect.all(
                    Array.from({ length: racers }, () => publish.pipe(Effect.result)),
                    { concurrency: 'unbounded' }
                );
                const posts = yield* db
                    .select()
                    .from(lineupDelivery)
                    .where(and(eq(lineupDelivery.sessionId, sessionId), eq(lineupDelivery.status, 'sent')));
                const proposals = yield* Effect.all(
                    Array.from({ length: racers }, () => claimProposal(sessionId, now)),
                    { concurrency: 'unbounded' }
                );
                yield* db
                    .update(teamDraft)
                    .set({ changedAt: new Date(now.getTime() + 330_000) })
                    .where(eq(teamDraft.sessionId, sessionId));
                const notices = yield* Effect.all(
                    Array.from({ length: racers }, () =>
                        claimNotice(sessionId, new Date(now.getTime() + 360_000), new Date('2026-12-04T18:30:00Z'))
                    ),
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
            const telegram = yield* TelegramService;
            const { communityId, raceChat, input, publish } = yield* plannedGame('race-unlocked', 90);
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
            const during = yield* planLineup(input);
            const late = yield* publishLineup({ ...input, version: during.version, fingerprint: during.fingerprint }).pipe(
                Effect.timeoutOption('2 seconds')
            );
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
            const signupService = yield* SignupService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* gameWithPlayers('race-roster', Math.floor(performance.now()) * 100 + 70);
            const { row } = yield* openDraft(communityId, sessionId, null);
            const players = row.state.teams.flat();
            const changes = yield* Effect.all(
                Array.from({ length: racers }, (_entry, admin) =>
                    changeDraft({ sessionId, version: row.version, key: `${admin}:R`, actorPersonId: null }, state =>
                        signupService
                            .remove(
                                { communityId, sessionId, actorPersonId: null },
                                { personId: players[admin] ?? '', withGuests: false, isNoShow: false }
                            )
                            .pipe(Effect.as({ ...state }))
                    )
                ),
                { concurrency: 'unbounded' }
            );
            const out = yield* db
                .select({ personId: signup.personId })
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.status, 'out')));

            expect(changes.filter(change => change._tag === 'changed')).toHaveLength(1);
            expect(out).toHaveLength(1);
        })
    );
});

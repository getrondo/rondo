import { layer, expect } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { requiredId } from '@rondo/contracts/testing';
import { SeatService, SessionDeletionService, failureOf } from '@rondo/core';
import { raceDatabaseUrl } from '@rondo/core/testing';
import { adminState, DbService, processedUpdate, session, telegramPoll, venue } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Random from 'effect/Random';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { RaceMenuLayer } from '../@generic/layer/race-menu.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { startUpdatesAt } from '../@generic/util/start-updates-at.util.ts';

const withoutPostgres = isEmptyString(raceDatabaseUrl);

const holdReply = Effect.fn('Test.holdReply')(function* <Value, Failure, Requirements>(
    method: string,
    work: Effect.Effect<Value, Failure, Requirements>
) {
    const received = yield* Deferred.make<boolean>();
    const resume = yield* Deferred.make<boolean>();
    const fiber = yield* work.pipe(
        Effect.updateService(TelegramService, telegram => ({
            ...telegram,
            call: (name, request, options) =>
                telegram
                    .call(name, request, options)
                    .pipe(
                        Effect.tap(() =>
                            name === method ? Deferred.succeed(received, true).pipe(Effect.andThen(Deferred.await(resume))) : Effect.void
                        )
                    )
        })),
        Effect.forkChild
    );
    yield* Deferred.await(received);
    return () => Deferred.succeed(resume, true).pipe(Effect.andThen(Fiber.join(fiber)));
});

const nextAdmin = Random.nextIntBetween(3_000_000, 3_900_000).pipe(Effect.tap(id => startUpdatesAt(id * 1000)));

layer(RaceMenuLayer, { timeout: 120_000, excludeTestServices: true })('slow Telegram replies on Postgres', it => {
    it.effect.skipIf(withoutPostgres)('retries a blocked venue name once and keeps concurrent delivery outside the reply', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const adminId = yield* nextAdmin;
            const { communityId } = yield* seasonFixture.seedSeason(`typed-race-${adminId}`, { groupChatId: -adminId, adminId });
            const admin = conversation(recorder, adminId);
            yield* admin.type('/newgame');
            yield* admin.tap('North Arena');
            yield* admin.tap('➕ Нове місце');
            const updateId = adminId * 1000 + 500;
            const input = deliver({
                update_id: updateId,
                message: {
                    message_id: updateId,
                    date: 0,
                    from: { id: adminId, is_bot: false, first_name: 'Admin' },
                    chat: { id: adminId, type: 'private', first_name: 'Admin' },
                    text: 'River Park'
                }
            });
            const lockDialog = () =>
                db
                    .select()
                    .from(adminState)
                    .where(eq(adminState.tgUserId, BigInt(adminId)))
                    .for('update');
            const locked = yield* Deferred.make<boolean>();
            const release = yield* Deferred.make<boolean>();
            const holder = yield* db
                .transaction(() =>
                    lockDialog().pipe(Effect.andThen(Deferred.succeed(locked, true)), Effect.andThen(Deferred.await(release)))
                )
                .pipe(Effect.forkChild);
            yield* Deferred.await(locked);
            const error = yield* Effect.flip(input).pipe(Effect.ensuring(Deferred.succeed(release, true)));
            yield* Fiber.join(holder);
            expect(failureOf(error).code).toBe('lock_timeout');
            const claim = () => db.select().from(processedUpdate).where(eq(processedUpdate.updateId, updateId));
            expect(yield* claim()).toMatchObject([{ attempts: 0, typedReply: null, doneAt: null }]);

            const start = recorder.calls.length;
            const finish = yield* holdReply('sendMessage', input);
            const [dialog] = yield* db.transaction(lockDialog);
            expect(dialog?.draft).toMatchObject({ view: 'map' });
            const [pending] = yield* claim();
            expect(pending).toMatchObject({ attempts: 1, typedReply: { communityId } });
            expect(pending?.doneAt).toBeInstanceOf(Date);
            expect(yield* Effect.flip(input)).toMatchObject({ _tag: 'UpdateInProgressError' });
            yield* finish();
            yield* input;
            expect(recorder.calls.slice(start).filter(call => call.method === 'sendMessage')).toHaveLength(1);
            const places = yield* db.select().from(venue).where(eq(venue.communityId, communityId));
            expect(places.filter(place => place.name === 'River Park')).toMatchObject([{ address: null }]);
        })
    );

    it.effect.skipIf(withoutPostgres)('saves the poll once when the first receipt lock times out', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const adminId = yield* nextAdmin;
            const { communityId } = yield* seasonFixture.seedSeason(`retry-receipt-${adminId}`, { groupChatId: -adminId, adminId });
            const admin = conversation(recorder, adminId);
            yield* admin.type('/newgame');
            const finish = yield* holdReply('sendPoll', admin.tap('✅ Надіслати'));
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const sessionId = requiredId(game?.id);
            const saving = yield* db.transaction(() =>
                Effect.gen(function* () {
                    yield* db.select().from(session).where(eq(session.id, sessionId)).for('update');
                    const fiber = yield* finish().pipe(Effect.forkScoped);
                    yield* Effect.sleep('2300 millis');
                    return fiber;
                })
            );
            yield* Fiber.join(saving);
            expect(recorded.pollsTo(recorder, -adminId)).toHaveLength(1);
            expect(recorder.calls.filter(call => call.method === 'stopPoll')).toHaveLength(0);
            expect(yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId))).toMatchObject([
                { pollId: recorded.lastPollId(recorder, -adminId) }
            ]);
        })
    );

    it.effect.skipIf(withoutPostgres)('releases the community and game while sending and accepts an early vote on redelivery', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const adminId = yield* nextAdmin;
            const { communityId } = yield* seasonFixture.seedSeason(`slow-create-${adminId}`, { groupChatId: -adminId, adminId });
            const admin = conversation(recorder, adminId);
            yield* admin.type('/newgame');
            const finish = yield* holdReply('sendPoll', admin.tap('✅ Надіслати'));
            const [game] = yield* db.withCommunityLock({ id: communityId }, seasonFixture.gamesOn(communityId, '2026-11-27'));
            const sessionId = requiredId(game?.id);
            yield* db.transaction(() => seats.lockSession(sessionId));
            const vote = {
                update_id: adminId * 1000 + 500,
                poll_answer: {
                    poll_id: recorded.lastPollId(recorder, -adminId),
                    user: { id: adminId + 1, first_name: 'Early', is_bot: false },
                    option_ids: [0],
                    option_persistent_ids: []
                }
            };
            expect(yield* deliver(vote).pipe(Effect.flip)).toMatchObject({ _tag: 'UpdateInProgressError' });
            yield* finish();
            yield* deliver(vote);
            expect(yield* seats.roster(sessionId)).toMatchObject([{ displayName: 'Early' }]);
            expect(recorded.pollsTo(recorder, -adminId)).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('closes the unsaved poll but keeps an edit made during publication', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const adminId = yield* nextAdmin;
            const { communityId } = yield* seasonFixture.seedSeason(`slow-edit-${adminId}`, { groupChatId: -adminId, adminId });
            const admin = conversation(recorder, adminId);
            yield* admin.type('/newgame');
            const finish = yield* holdReply('sendPoll', admin.tap('✅ Надіслати'));
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const sessionId = requiredId(game?.id);
            yield* db.update(session).set({ capacityMax: 30 }).where(eq(session.id, sessionId));
            yield* finish();
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ capacityMax: 30 }]);
            expect(recorder.calls.filter(call => call.method === 'stopPoll')).toHaveLength(1);
            expect(yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId))).toEqual([]);
        })
    );

    it.effect.skipIf(withoutPostgres)('keeps a game when a player votes while Telegram is stopping the poll', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const { admin, vote, sessionId } = yield* listGame(recorder, yield* nextAdmin, 10);
            yield* admin.tap('🗑 Видалити гру');
            const finish = yield* holdReply('stopPoll', admin.tap('🗑 Видалити назавжди'));
            yield* vote(1, 'Late');
            yield* finish();
            expect(admin.screen().text).toContain('Гру не видалено, її можна скасувати');
            expect(yield* seats.roster(sessionId)).toMatchObject([{ displayName: 'Late' }]);
            const polls = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));
            expect(polls).toHaveLength(1);
            expect(polls[0]?.closedAt).toBeInstanceOf(Date);
        })
    );

    it.effect.skipIf(withoutPostgres)('keeps three lock timeouts from exhausting a vote', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const adminId = yield* nextAdmin;
            const { sessionId, chatId } = yield* listGame(recorder, adminId, 10);
            const vote = {
                update_id: adminId * 1000 + 555,
                poll_answer: {
                    poll_id: recorded.lastPollId(recorder, chatId),
                    user: { id: adminId + 1, first_name: 'Waiting', is_bot: false },
                    option_ids: [0],
                    option_persistent_ids: []
                }
            };
            const locked = yield* Deferred.make<boolean>();
            const release = yield* Deferred.make<boolean>();
            const blocker = yield* db
                .transaction(() =>
                    Effect.gen(function* () {
                        yield* db.select().from(session).where(eq(session.id, sessionId)).for('update');
                        yield* Deferred.succeed(locked, true);
                        yield* Deferred.await(release);
                    })
                )
                .pipe(Effect.forkChild);
            yield* Deferred.await(locked);
            for (let attempt = 0; attempt < 3; attempt += 1) {
                const failure = yield* deliver(vote).pipe(Effect.flip);
                expect(failureOf(failure).code).toBe('lock_timeout');
            }
            yield* Deferred.succeed(release, true);
            yield* Fiber.join(blocker);
            yield* deliver(vote);
            expect(yield* seats.roster(sessionId)).toMatchObject([{ displayName: 'Waiting' }]);
        })
    );

    it.effect.skipIf(withoutPostgres)('tells the second admin that deletion is in progress', () =>
        recordTelegram(function* ({ recorder }) {
            const deletion = yield* SessionDeletionService;
            const { admin, communityId, sessionId } = yield* listGame(recorder, yield* nextAdmin, 10);
            yield* admin.tap('🗑 Видалити гру');
            const finish = yield* holdReply('stopPoll', admin.tap('🗑 Видалити назавжди'));
            const second = yield* deletion
                .deleteGame({ communityId, sessionId, today: '2026-11-26', actorPersonId: null, approval: { _tag: 'mention' } })
                .pipe(Effect.flip);
            yield* finish();
            expect(failureOf(second).code).toBe('lock_timeout');
            expect(recorder.calls.filter(call => call.method === 'stopPoll')).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('keeps the game and advises cancellation after the final lock times out', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { admin, communityId, sessionId } = yield* listGame(recorder, yield* nextAdmin, 10);
            yield* admin.tap('🗑 Видалити гру');
            const finish = yield* holdReply('stopPoll', admin.tap('🗑 Видалити назавжди'));
            yield* db.withCommunityLock({ id: communityId }, finish());
            expect(admin.screen().text).toContain('Гру не видалено, її можна скасувати');
            expect(yield* db.select().from(session).where(eq(session.id, sessionId))).toHaveLength(1);
            expect(recorder.calls.filter(call => call.method === 'stopPoll')).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('answers the admin when the game lock is busy without stopping the poll', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { admin, sessionId } = yield* listGame(recorder, yield* nextAdmin, 10);
            yield* admin.tap('🗑 Видалити гру');
            const locked = yield* Deferred.make<boolean>();
            const release = yield* Deferred.make<boolean>();
            const blocker = yield* db
                .transaction(() =>
                    Effect.gen(function* () {
                        yield* db.select().from(session).where(eq(session.id, sessionId)).for('update');
                        yield* Deferred.succeed(locked, true);
                        yield* Deferred.await(release);
                    })
                )
                .pipe(Effect.forkChild);
            yield* Deferred.await(locked);
            yield* admin.tap('🗑 Видалити назавжди');
            yield* Deferred.succeed(release, true);
            yield* Fiber.join(blocker);
            expect(admin.screen().text).toContain('Спробуй за кілька секунд');
            expect(recorder.calls.filter(call => call.method === 'stopPoll')).toHaveLength(0);
        })
    );
});

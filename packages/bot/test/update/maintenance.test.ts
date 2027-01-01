import { layer, expect } from '@effect/vitest';
import { type SessionIdType, MembershipStatusEnum, RecordSourceEnum, SessionStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { TelegramAccountService } from '@rondo/core';
import { seedGame as seedBareGame, CoreTestLayer } from '@rondo/core/testing';
import {
    DbService,
    signup,
    attendance,
    telegramPoll,
    session,
    lineupEntry,
    team,
    teamMember,
    pendingAction,
    processedUpdate,
    AssignedByEnum,
    AttendanceOutcomeEnum,
    EntryResolutionEnum,
    PendingActionStatusEnum
} from '@rondo/db';
import { recordingTest, makeRecorder, refusal } from '@rondo/telegram/testing';
import { eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { BotLayer } from '../../src/update/layer/bot.layer.ts';
import { runMaintenance } from '../../src/update/task/run-maintenance.task.ts';

const afterTheGame = new Date('2026-12-04T22:00:00Z');

const seedGame = Effect.fn('test.seedGame')(function* (slug: string) {
    const telegramAccountService = yield* TelegramAccountService;

    const db = yield* DbService;
    const { communityId, sessionId } = yield* seedBareGame(slug);
    const people = yield* Effect.all(
        Array.from([1n, 2n, 3n], id =>
            telegramAccountService.syncMember(communityId, { id, firstName: `P${id}` }, MembershipStatusEnum.ACTIVE)
        ),
        { concurrency: 1 }
    );
    const first = requiredId(people[0]);
    const second = requiredId(people[1]);
    const third = requiredId(people[2]);
    yield* db.insert(signup).values([
        { sessionId, personId: first, status: SignupStatusEnum.IN },
        { sessionId, personId: second, status: SignupStatusEnum.IN },
        { sessionId, personId: third, status: SignupStatusEnum.WAITLISTED }
    ]);

    return { sessionId, first, second, third };
});

const outcomesOf = Effect.fn('test.outcomesOf')(function* (sessionId: SessionIdType) {
    const db = yield* DbService;
    const rows = yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId));

    return new Map(rows.map(row => [row.personId, row.outcome]));
});

const addPoll = Effect.fn('test.addPoll')(function* (sessionId: SessionIdType, pollId: string, messageId: number) {
    const db = yield* DbService;
    yield* db.insert(telegramPoll).values({ pollId, chatId: 100n, messageId, sessionId, options: ['in', 'out'] });
});

const isClosed = Effect.fn('test.isClosed')(function* (pollId: string) {
    const db = yield* DbService;
    const [poll] = yield* db.select().from(telegramPoll).where(eq(telegramPoll.pollId, pollId));

    return poll?.closedAt instanceof Date;
});

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const stopsOf = (messageId: number) =>
        recorder.calls.filter(call => call.method === 'stopPoll' && call.payload.message_id === messageId).length;

    return { recorder, stopsOf };
});

layer(BotLayer.pipe(Layer.provideMerge(CoreTestLayer)), { timeout: 60_000 })('nightly maintenance', it => {
    it.effect('fills sign-ups player by player when there is no line-up, and a manual outcome wins', () =>
        record(function* () {
            const db = yield* DbService;
            const { sessionId, first, second } = yield* seedGame('finish-signups-fc');
            yield* db
                .insert(attendance)
                .values({ sessionId, personId: first, outcome: AttendanceOutcomeEnum.NO_SHOW, source: RecordSourceEnum.MANUAL });
            yield* runMaintenance(afterTheGame);
            yield* runMaintenance(afterTheGame);
            const [game] = yield* db.select().from(session).where(eq(session.id, sessionId));
            const outcomes = yield* outcomesOf(sessionId);

            expect(game?.status).toBe('played');
            expect(outcomes).toEqual(
                new Map([
                    [first, 'no_show'],
                    [second, 'attended']
                ])
            );
        })
    );

    it.effect('lets the line-up decide, also with a player it could not name', () =>
        record(function* () {
            const db = yield* DbService;
            const posted = yield* seedGame('finish-lineup-fc');
            const unnamed = yield* seedGame('finish-unnamed-fc');
            const entry = { messageId: 5, teamOrdinal: 1, position: 1, resolvedBy: EntryResolutionEnum.ACCOUNT };
            yield* db.insert(lineupEntry).values([
                { ...entry, sessionId: posted.sessionId, personId: posted.third },
                { ...entry, sessionId: posted.sessionId, position: 2, personId: posted.first },
                { ...entry, sessionId: unnamed.sessionId, personId: null }
            ]);
            yield* db.insert(attendance).values({
                sessionId: posted.sessionId,
                personId: posted.first,
                outcome: AttendanceOutcomeEnum.LATE,
                source: RecordSourceEnum.MANUAL
            });
            yield* runMaintenance(afterTheGame);
            const outcomes = yield* outcomesOf(posted.sessionId);
            const none = yield* outcomesOf(unnamed.sessionId);

            expect(outcomes).toEqual(
                new Map([
                    [posted.first, 'late'],
                    [posted.third, 'attended']
                ])
            );
            expect(none.size).toBe(0);
        })
    );

    it.effect('takes the published teams as the line-up and ignores guests counted from chat', () =>
        record(function* () {
            const db = yield* DbService;
            const published = yield* seedGame('finish-teams-fc');
            const guests = yield* seedGame('finish-guests-fc');
            const refused = yield* seedGame('finish-refused-fc');
            const [draft] = yield* db.insert(team).values({ sessionId: refused.sessionId, ordinal: 1 }).returning();
            yield* db.insert(teamMember).values({
                teamId: requiredId(draft?.id),
                sessionId: refused.sessionId,
                personId: refused.third,
                assignedBy: AssignedByEnum.BALANCER
            });
            const [stored] = yield* db
                .insert(team)
                .values({ sessionId: published.sessionId, ordinal: 1, publishedAt: afterTheGame })
                .returning();
            yield* db.insert(teamMember).values({
                teamId: requiredId(stored?.id),
                sessionId: published.sessionId,
                personId: published.third,
                assignedBy: AssignedByEnum.BALANCER
            });
            yield* db.insert(lineupEntry).values({
                sessionId: guests.sessionId,
                messageId: 6,
                teamOrdinal: 0,
                position: 1,
                resolvedBy: EntryResolutionEnum.GUEST,
                isGuest: true,
                guestOfPersonId: guests.first
            });
            yield* runMaintenance(afterTheGame);
            const teams = yield* outcomesOf(published.sessionId);
            const signups = yield* outcomesOf(guests.sessionId);

            expect([...teams.keys()]).toEqual([published.third]);
            expect(new Set((yield* outcomesOf(refused.sessionId)).keys())).toEqual(new Set([refused.first, refused.second]));
            expect(new Set(signups.keys())).toEqual(new Set([guests.first, guests.second]));
        })
    );

    it.effect('finishes only games that are over, and no cancelled one', () =>
        record(function* () {
            const db = yield* DbService;
            const running = yield* seedGame('finish-running-fc');
            const cancelled = yield* seedGame('finish-cancelled-fc');
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, cancelled.sessionId));
            const before = yield* runMaintenance(new Date('2026-12-04T19:30:00Z'));
            const after = yield* runMaintenance(afterTheGame);
            const outcomes = yield* outcomesOf(cancelled.sessionId);
            const filled = yield* outcomesOf(running.sessionId);

            expect(before.finished).toBe(0);
            expect(after.finished).toBe(1);
            expect(outcomes.size).toBe(0);
            expect(filled.size).toBe(2);
        })
    );

    it.effect('tries again to close the polls of finished and cancelled games', () =>
        record(function* ({ recorder, stopsOf }) {
            const db = yield* DbService;
            const played = yield* seedGame('close-played-fc');
            const cancelled = yield* seedGame('close-cancelled-fc');
            const later = yield* seedGame('close-later-fc');
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, cancelled.sessionId));
            yield* db
                .update(session)
                .set({ startsAt: new Date('2027-01-01T18:00:00Z'), endsAt: null })
                .where(eq(session.id, later.sessionId));
            yield* addPoll(played.sessionId, 'close-played', 901);
            yield* addPoll(cancelled.sessionId, 'close-cancelled', 902);
            yield* addPoll(later.sessionId, 'close-later', 903);
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Too Many Requests: retry after 5', { error_code: 429 }));
            yield* runMaintenance(afterTheGame);
            const afterFailure = yield* isClosed('close-played');
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Request: poll has already been closed'));
            yield* runMaintenance(afterTheGame);
            yield* addPoll(played.sessionId, 'close-deleted', 904);
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Request: message to stop not found'));
            yield* runMaintenance(afterTheGame);
            recorder.failures.delete('stopPoll');
            yield* runMaintenance(afterTheGame);
            const closed = yield* Effect.all(
                Array.from(['close-played', 'close-cancelled', 'close-later', 'close-deleted'], pollId => isClosed(pollId)),
                { concurrency: 1 }
            );

            expect(afterFailure).toBe(false);
            expect(closed).toEqual([true, true, false, true]);
            expect([stopsOf(901), stopsOf(902), stopsOf(903)]).toEqual([2, 2, 0]);
        })
    );

    it.effect('removes the text of finished proposals after 30 days and keeps the receipt', () =>
        record(function* () {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedBareGame('scrub-fc');
            const kept = { _tag: 'create_session', chatId: '-100', topicId: 7 };
            const receipt = { sessionId };
            const propose = (status: PendingActionStatusEnum, createdAt: string) =>
                db
                    .insert(pendingAction)
                    .values({
                        communityId,
                        requestedByTgUserId: 42n,
                        kind: 'create_session',
                        payload: { ...kept, title: 'Secret', note: 'Call Ivan', preview: { html: 'Ivan' } },
                        summary: 'Game of Ivan',
                        status,
                        result: receipt,
                        createdAt: new Date(createdAt),
                        expiresAt: new Date(createdAt)
                    })
                    .returning({ id: pendingAction.id });
            const statuses = [
                PendingActionStatusEnum.PROPOSED,
                PendingActionStatusEnum.CONFIRMED,
                PendingActionStatusEnum.REJECTED,
                PendingActionStatusEnum.FAILED
            ] as const;

            for (const status of statuses) {
                yield* propose(status, '2026-11-04T21:59:00Z');
            }

            const [recent] = yield* propose(PendingActionStatusEnum.CONFIRMED, '2026-11-04T22:01:00Z');
            yield* runMaintenance(afterTheGame);
            yield* runMaintenance(afterTheGame);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            const scrubbed = rows.filter(row => row.id !== recent?.id);

            expect(scrubbed.map(row => row.status).toSorted()).toEqual(['confirmed', 'expired', 'failed', 'rejected']);
            expect(scrubbed.map(({ summary, payload, result }) => ({ summary, payload, result }))).toEqual(
                scrubbed.map(() => ({ summary: '', payload: kept, result: receipt }))
            );
            expect(rows.find(row => row.id === recent?.id)).toMatchObject({ summary: 'Game of Ivan', payload: { note: 'Call Ivan' } });
        })
    );

    it.effect('tells the owners once a day how many updates were dropped, and nothing about them', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const ownerNotes = () =>
                recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === 42).map(call => call.payload.text);
            const row = { attempts: 3, at: new Date('2026-12-04T10:00:00Z') };
            yield* db.insert(processedUpdate).values([
                { ...row, updateId: 700_001 },
                { ...row, updateId: 700_002 },
                { ...row, updateId: 700_003, attempts: 2 },
                { ...row, updateId: 700_004, doneAt: row.at },
                { ...row, updateId: 700_005, at: new Date('2026-12-03T10:00:00Z') }
            ]);
            yield* runMaintenance(afterTheGame);
            yield* runMaintenance(afterTheGame);
            yield* db.delete(processedUpdate);

            expect(ownerNotes()).toEqual(['⚠️ За добу не оброблено повідомлень: 2. Подивись журнал.']);
        })
    );

    it.effect('goes on after a failed step and tells the owners once a day', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* seedGame('finish-broken-fc');
            const before = recorder.calls.length;
            const later = new Date('2026-12-05T22:00:00Z');
            yield* db.execute(sql`alter function analytics.refresh_all() rename to refresh_gone`);
            const broken = yield* runMaintenance(later);
            yield* runMaintenance(later);
            yield* db.execute(sql`alter function analytics.refresh_gone() rename to refresh_all`);
            const healthy = yield* runMaintenance(new Date('2026-12-06T22:00:00Z'));
            const [game] = yield* db.select().from(session).where(eq(session.id, sessionId));
            const notes = recorder.calls.slice(before).filter(call => call.method === 'sendMessage');

            expect(broken.failed).toBe(1);
            expect(game?.status).toBe('played');
            expect(healthy.failed).toBe(0);
            expect(notes.map(call => [call.payload.chat_id, call.payload.text])).toEqual([
                [42, '⚠️ Нічне обслуговування: збоїв 1. Подивись журнал.']
            ]);
        })
    );
});

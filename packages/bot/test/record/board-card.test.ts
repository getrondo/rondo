import { randomUUID } from 'node:crypto';

import { expect, layer } from '@effect/vitest';
import { addGoal, choosePair, creditGoal, emptyPhone, endMatch, recordOf, undoLast } from '@rondo/board';
import { requiredId, testId } from '@rondo/contracts/testing';
import { GameRecordService } from '@rondo/core';
import { recordTelegram, type TelegramRecorderInterface } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';

import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { postedNight } from '../@generic/util/posted-night.util.ts';

import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';

const tap = { now: testClock.kickOff, newId: randomUUID };
const now = new Date(tap.now);
const dated = (entry: (typeof PhoneSchema.Type)['pending'][number]) => ({ ...entry, happenedAt: new Date(entry.happenedAt) });
const setup = Effect.fn('test.boardAndCard')(function* (recorder: TelegramRecorderInterface, adminId: number) {
    const service = yield* GameRecordService;
    const { sessionId, group, playerNumbered, people } = yield* postedNight(recorder, `board-card-${adminId}`, { adminId, teams: 3 });
    const view = yield* service.load(sessionId);
    const personId = requiredId(people[0]);
    const board: typeof BoardViewSchema.Type = {
        title: 'Game',
        isAdmin: false,
        me: personId,
        rules: view.rules,
        players: view.players,
        entries: view.entries,
        teams: view.teams.map(team => ({ ...team, name: String(team.ordinal) }))
    };
    const send = (entries: (typeof PhoneSchema.Type)['pending']) =>
        service.addEntries({
            sessionId,
            personId,
            now,
            entries: entries.map(dated)
        });
    const player = playerNumbered(1);
    yield* group.tap(player, '➕ Матч');
    const card = (label: string) => group.tapCard(player, label);

    return { board, send, card, group, load: service.load(sessionId) };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('board and card results', it => {
    it.effect('keeps offline rematches and credits when the card got the first two results before a split upload', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 821);
            const id = testId.entry(randomUUID());
            const started = addGoal(1, 1, id)(choosePair(emptyPhone, 1, [2, 1]), board, tap);
            const credited = creditGoal(started, tap, { goalId: id, scorerId: board.me, assistId: null });
            const first = endMatch(1)(credited, board, tap);
            const second = endMatch(1)(choosePair(first, 1, [1, 3]), board, tap);
            const third = endMatch(1)(choosePair(second, 1, [1, 2]), board, { ...tap, now: tap.now + 120_000 });
            yield* card('🔴');
            yield* card('🤝');
            yield* send(third.pending.slice(0, 2));
            yield* send(third.pending.slice(2));
            const { record, entries } = yield* send(third.pending);
            expect(entries).toHaveLength(third.pending.length + 2);
            expect(record.matches).toMatchObject([
                { teams: [2, 1], score: [0, 1], goals: [{ id, side: 1, scorerId: board.me }] },
                { teams: [1, 3], score: [0, 0] },
                { teams: [1, 2], score: [0, 0] }
            ]);
            expect(record.waiting).toHaveLength(0);
            expect(record.totals.get(board.me)).toBe(1);
        })
    );

    it.effect('keeps both results visible when the uploaded score contradicts the card winner', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 822);
            const phone = endMatch(1)(emptyPhone, board, tap);
            yield* card('🔴');
            const { record } = yield* send(phone.pending);
            expect(record.matches).toMatchObject([{ score: null, winner: 1 }, { score: [0, 0] }]);
            expect(record.waiting).toHaveLength(0);
        })
    );

    it.effect('shows the recorded board result when a late card names the other winner', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card, group, load } = yield* setup(recorder, 823);
            const id = testId.entry(randomUUID());
            const phone = endMatch(1)(addGoal(1, 0, id)(emptyPhone, board, tap), board, tap);
            yield* send(phone.pending);
            yield* card('🔵');
            expect(group.toast()).toBe('Уже записано: 🔴 1:0 🔵');
            expect(group.card().text).toContain(group.toast());
            const { record, entries } = yield* load;
            expect(entries).toHaveLength(2);
            expect(record.matches).toMatchObject([{ score: [1, 0], goals: [{ id }] }]);
            expect(record.waiting).toHaveLength(0);
        })
    );

    it.effect('keeps a live match through a split upload and prefers its goals once it ends', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 825);
            const id = testId.entry(randomUUID());
            const phone = endMatch(1)(addGoal(1, 0, id)(emptyPhone, board, tap), board, tap);
            yield* card('Рахунок');
            yield* card('1:0');
            const { record, entries } = yield* send(phone.pending.slice(0, 1));
            expect(record.waiting).toHaveLength(0);
            expect(entries[0]?.body).toMatchObject({ kind: 'score', card: true });
            expect(record.matches).toMatchObject([
                { score: [1, 0], isFinal: true },
                { goals: [{ id }], isFinal: false }
            ]);
            expect(record.active.get(1)?.goals).toMatchObject([{ id }]);
            const pending = phone.pending.slice(1);
            const local = recordOf({ ...board, entries }, pending);
            expect(local.matches).toMatchObject([{ score: [1, 0], goals: [{ id }], isFinal: true }]);
            expect((yield* send(pending)).record).toEqual(local);
        })
    );

    it.effect('keeps a stale phone rematch and a result from a clock an hour ahead', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 827);
            yield* card('🤝');
            const late = endMatch(1)(emptyPhone, board, { ...tap, now: tap.now + 3_600_000 });
            const { record, entries } = yield* send(late.pending);
            expect(entries[1]?.happenedAt).toBe(tap.now + 3_600_000);
            expect(record.matches).toMatchObject([{ score: null }, { score: [0, 0] }]);
        })
    );

    it.effect('keeps the finish when the card match is removed between batches', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 826);
            const id = testId.entry(randomUUID());
            const phone = endMatch(1)(addGoal(1, 0, id)(emptyPhone, board, tap), board, tap);
            yield* card('🔴');
            const first = yield* send(phone.pending.slice(0, 1));
            const targetId = requiredId(first.record.matches[0]?.id);
            const remove = { kind: 'remove', targetId } as const;
            const byCard = requiredId(first.entries[0]?.by);
            const service = yield* GameRecordService;
            yield* service.addEntries({
                sessionId: first.game.id,
                personId: byCard,
                now,
                entries: [{ id: testId.entry(randomUUID()), body: remove, happenedAt: now }]
            });
            const saved = yield* send(phone.pending.slice(1));
            expect(saved.record.matches).toMatchObject([{ score: [1, 0], goals: [{ id }], isFinal: true }]);
            expect(saved.record.waiting).toHaveLength(0);
        })
    );

    it.effect('restores the card result when a non-admin removes the board finish', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 828);
            yield* card('🤝');
            const saved = yield* send(endMatch(1)(emptyPhone, board, tap).pending);
            expect(saved.record.matches).toMatchObject([{ score: [0, 0] }]);
            expect(saved.entries[1]?.isAdmin).toBe(false);
            const targetId = requiredId(saved.record.matches[0]?.id);
            const removed = yield* send([{ id: testId.entry(randomUUID()), body: { kind: 'remove', targetId }, happenedAt: tap.now }]);
            expect(removed.record.matches).toMatchObject([{ score: null, winner: 0 }]);
            expect(removed.record.waiting).toHaveLength(0);
        })
    );

    it.effect('pairs the corrected card winner after a wrong tap is undone', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 829);
            const id = testId.entry(randomUUID());
            const phone = endMatch(1)(addGoal(1, 0, id)(emptyPhone, board, tap), board, tap);
            yield* card('🔵');
            yield* card('Скасувати');
            yield* card('🔴');
            const saved = yield* send(phone.pending);
            expect(saved.record.matches).toMatchObject([{ score: [1, 0], goals: [{ id }] }]);
            expect(saved.record.waiting).toHaveLength(0);
        })
    );

    it.effect('keeps the card while a non-admin undoes and repeats the finish and goal', () =>
        recordTelegram(function* ({ recorder }) {
            const { board, send, card } = yield* setup(recorder, 824);
            const goal = addGoal(1, 0, testId.entry(randomUUID()))(emptyPhone, board, tap);
            const phone = endMatch(1)(goal, board, tap);
            yield* card('🔴');
            yield* send(phone.pending);
            const reopened = undoLast(phone, tap, 1);
            const live = yield* send(reopened.pending);
            expect(live.record.matches).toMatchObject([{ score: null }, { score: [1, 0], isFinal: false }]);
            const undone = undoLast(reopened, tap, 1);
            expect((yield* send(undone.pending)).record.matches).toMatchObject([{ score: null }]);
            const id = testId.entry(randomUUID());
            const repeated = endMatch(1)(addGoal(1, 0, id)(undone, board, tap), board, tap);
            const saved = yield* send(repeated.pending);
            expect(saved.record.matches).toMatchObject([{ score: [1, 0], goals: [{ id }] }]);
            expect(saved.record.waiting).toHaveLength(0);
        })
    );
});

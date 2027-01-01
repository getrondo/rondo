import { createHmac } from 'node:crypto';

import { layer, expect } from '@effect/vitest';
import { emptyPhone, fieldView, recordOf, addGoal, creditGoal, endMatch, undoLast, receive } from '@rondo/board';
import { testId, requiredId } from '@rondo/contracts/testing';
import { GameRecordService, winnerOf } from '@rondo/core';
import { recordTelegram } from '@rondo/telegram/testing';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { toShortId } from '../../src/@generic/util/to-short-id.util.ts';
import { BoardService } from '../../src/board/service/board.service.ts';
import { RecordPostService } from '../../src/record/service/record-post.service.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { postedNight } from '../@generic/util/posted-night.util.ts';

import type { EntryIdType, SessionIdType, PersonIdType, PhoneSchema } from '@rondo/contracts';

const token = '1:board';

const testLayer = Layer.mergeAll(
    MenuTestLayer,
    ConfigProvider.layer(
        ConfigProvider.fromUnknown({
            TELEGRAM_BOT_TOKEN: token,
            TELEGRAM_BOARD_LINK: 'https://t.me/test_bot',
            VERCEL_PROJECT_PRODUCTION_URL: 'board.test'
        })
    )
);

const signed = (tgUserId: number, at = testClock.kickOff, key = token) => {
    const fields = {
        auth_date: String(Math.floor(at / 1000)),
        query_id: 'q',
        user: JSON.stringify({ id: tgUserId, language_code: 'uk' })
    };
    const lines = Object.entries(fields).map(([name, value]) => `${name}=${value}`);
    const secret = createHmac('sha256', 'WebAppData').update(key).digest();
    const hash = createHmac('sha256', secret).update(lines.join('\n')).digest('hex');

    return new URLSearchParams({ ...fields, hash }).toString();
};

let nextId = 0;

const tap = (now = testClock.kickOff) => ({
    now,
    newId: () => {
        nextId += 1;

        return `019ab2c3-0000-7000-8000-${String(nextId).padStart(12, '0')}`;
    }
});

const phoneOf = (tgUserId: number, sessionId: SessionIdType) => {
    let phone: typeof PhoneSchema.Type = emptyPhone;
    const boardNow = () => phone.board ?? Effect.runSync(Effect.die('no board'));

    return {
        now: () => phone,
        view: () => fieldView(phone, boardNow(), 1),
        record: () => recordOf(boardNow(), phone.pending),
        goal: (side: 0 | 1) => {
            const goalId = testId.entry(tap().newId());
            phone = addGoal(1, side, goalId)(phone, boardNow(), tap());

            return goalId;
        },
        credit: (goalId: EntryIdType, scorerId: PersonIdType) => {
            phone = creditGoal(phone, tap(), { goalId, scorerId, assistId: null });
        },
        end: (leaves?: number) => {
            phone = endMatch(1, leaves)(phone, boardNow(), tap());
        },
        undo: () => {
            phone = undoLast(phone, tap(), 1);
        },
        // The request arrives, but its answer may get lost on the way back
        sync: (isAnswerLost = false) =>
            Effect.gen(function* () {
                const { refreshPost } = yield* RecordPostService;
                const { answerBoard } = yield* BoardService;

                const sent = phone.pending;
                const { answer, isChanged } = yield* answerBoard({
                    initData: signed(tgUserId),
                    gameId: toShortId(sessionId),
                    mark: phone.mark,
                    entries: sent
                });

                if (isChanged) {
                    yield* refreshPost(sessionId);
                }

                if (!isAnswerLost) {
                    phone = receive(phone, sent, answer);
                }

                return answer;
            })
    };
};

layer(testLayer, { timeout: 60_000, excludeTestServices: true })('the live board', it => {
    it.effect('plays an evening without a network and delivers it once, even when answers get lost', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const { sessionId, admin, group, playerNumbered, people } = yield* postedNight(recorder, 'board-offline', {
                adminId: 701,
                teams: 3
            });
            const phone = phoneOf(playerNumbered(0), sessionId);
            yield* phone.sync();
            expect(group.post().buttons.at(-1)?.url).toBe(`https://t.me/test_bot?startapp=${toShortId(sessionId)}`);
            yield* admin.tap('Назад');
            expect(JSON.stringify(recorder.calls.at(-2))).toContain(`https://board.test/game?g=${toShortId(sessionId)}`);

            const goalId = phone.goal(0);
            phone.credit(goalId, requiredId(people[1]));
            phone.goal(0);
            phone.end();
            expect(phone.view().teams).toStrictEqual([1, 3]);
            phone.goal(1);
            phone.goal(1);
            phone.undo();
            phone.goal(1);
            phone.end();
            phone.goal(0);
            phone.goal(1);
            phone.end(3);
            const alone = phone.record();
            expect(phone.now().pending.length).toBeGreaterThan(10);

            yield* phone.sync(true);
            yield* phone.sync(true);
            yield* phone.sync();
            const { record, standings } = yield* gameRecordService.load(sessionId);

            expect(phone.now().pending).toStrictEqual([]);
            expect(alone).toMatchObject(record);
            expect(record.matches.map(({ score }) => score)).toStrictEqual([
                [2, 0],
                [0, 2],
                [1, 1]
            ]);
            expect(standings.map(({ team, points }) => [team, points])).toStrictEqual([
                [3, 4],
                [1, 3],
                [2, 1]
            ]);
            expect(group.posts()).toBe(1);
            expect(group.post().text).toContain('🏆 <b>🟢 Зелені</b>');
            expect(group.post().text).toContain('Голи: Bohdan');
        })
    );

    it.effect('brings two phones and the group post to the same record', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'board-two', { adminId: 702, teams: 2 });
            const first = phoneOf(playerNumbered(0), sessionId);
            const second = phoneOf(playerNumbered(5), sessionId);
            yield* first.sync();
            yield* second.sync();
            first.goal(0);
            yield* first.sync();
            yield* second.sync();
            expect(second.view().score).toStrictEqual([1, 0]);
            second.goal(1);
            yield* second.sync();
            yield* first.sync();
            first.goal(0);
            first.end();
            yield* first.sync();
            yield* second.sync();
            yield* group.tap(playerNumbered(2), 'Мої голи');
            yield* group.tapCard(playerNumbered(2), '2');
            yield* first.sync();

            const view = yield* gameRecordService.load(sessionId);
            expect(view.record.matches).toHaveLength(1);
            expect(view.record.matches[0]).toMatchObject({ score: [2, 1], isFinal: true });
            expect(winnerOf(view)).toBe(1);
            expect(first.record()).toMatchObject(view.record);
            expect((yield* second.sync()).board).not.toBeNull();
            expect((yield* second.sync()).board).toBeNull();
        })
    );

    it.effect('refuses a forged, an old and a stranger’s request, and keeps the taps on the phone', () =>
        recordTelegram(function* ({ recorder }) {
            const { answerBoard } = yield* BoardService;

            const { sessionId, playerNumbered } = yield* postedNight(recorder, 'board-refused', { adminId: 703, teams: 2 });
            const ask = (initData: string) =>
                answerBoard({ initData, gameId: toShortId(sessionId), mark: null, entries: [] }).pipe(Effect.flip);
            const player = playerNumbered(0);

            expect(yield* ask(signed(player, testClock.kickOff, '2:other'))).toMatchObject({ reason: 'forged' });
            expect(yield* ask(`${signed(player)}&extra=1`)).toMatchObject({ reason: 'forged' });
            expect(yield* ask('')).toMatchObject({ reason: 'forged' });
            expect(yield* ask(signed(player, testClock.kickOff - 8 * 24 * 60 * 60_000))).toMatchObject({ reason: 'expired' });
            expect(yield* ask(signed(99_703))).toMatchObject({ failure: { code: 'not_a_player' } });

            const phone = phoneOf(player, sessionId);
            yield* phone.sync();
            phone.goal(0);
            yield* testClock.setNow(testClock.kickOff + 40 * 24 * 60 * 60_000);
            yield* phone.sync().pipe(Effect.flip);
            expect(phone.now().pending).toHaveLength(1);
        })
    );

    it.effect('keeps the taps on the phone when the record of a game is full', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const { sessionId, playerNumbered, people } = yield* postedNight(recorder, 'board-full', { adminId: 704, teams: 2 });
            const now = new Date(testClock.kickOff);
            const entries = Array.from({ length: 999 }, () => ({
                id: testId.entry(tap().newId()),
                happenedAt: now,
                body: { kind: 'total' as const, playerId: requiredId(people[0]), goals: 1 }
            }));
            yield* gameRecordService.addEntries({ sessionId, personId: requiredId(people[0]), now, entries });
            const phone = phoneOf(playerNumbered(0), sessionId);
            yield* phone.sync();
            phone.credit(phone.goal(0), requiredId(people[1]));

            expect(yield* phone.sync().pipe(Effect.flip)).toMatchObject({ failure: { code: 'record_full' } });
            expect(phone.now().pending).toHaveLength(2);
        })
    );
});

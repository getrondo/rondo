import { createHmac } from 'node:crypto';

import { layer, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { emptyPhone, choosePair, type PairType, fieldView, recordOf, addGoal, creditGoal, endMatch, undoLast, receive } from '@rondo/board';
import {
    DrawRuleEnum,
    LocaleEnum,
    WinRuleEnum,
    type EntryIdType,
    type SessionIdType,
    type PersonIdType,
    type PhoneSchema
} from '@rondo/contracts';
import { testId, requiredId } from '@rondo/contracts/testing';
import { toShortId, TelegramAccountService, GameRecordService, winnerOf } from '@rondo/core';
import { recordTelegram } from '@rondo/telegram/testing';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { BoardService } from '../../src/board/service/board.service.ts';
import { RecordPostService } from '../../src/record/service/record-post.service.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { postedNight } from '../@generic/util/posted-night.util.ts';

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

const phoneOf = (tgUserId: number, sessionId: SessionIdType, supportsOutcomes = true) => {
    let phone: typeof PhoneSchema.Type = emptyPhone;
    const boardNow = () => phone.board ?? Effect.runSync(Effect.die('no board'));

    return {
        now: () => phone,
        view: (field: 1 | 2 = 1) => fieldView(phone, boardNow(), field),
        choose: (pair: PairType) => {
            phone = choosePair(phone, 1, pair);
        },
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
                    ...(supportsOutcomes ? { supportsOutcomes } : {}),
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
    it.effect('returns the player’s chosen language even when the launch says Ukrainian', () =>
        recordTelegram(function* ({ recorder }) {
            const accounts = yield* TelegramAccountService;
            const { sessionId, playerNumbered, group } = yield* postedNight(recorder, 'board-language', { adminId: 739, teams: 3 });
            const player = playerNumbered(0);
            const phone = phoneOf(player, sessionId);
            yield* phone.sync();
            expect(phone.now().board?.locale).toBe(LocaleEnum.UK);
            yield* accounts.chooseLanguage(BigInt(player), LocaleEnum.DE);
            yield* phone.sync();
            const { board } = phone.now();
            expect(board?.locale).toBe(LocaleEnum.DE);
            expect(board?.title).toContain('Fr ');
            expect(board?.teams.map(team => team.name)).toContain('Rot');
            yield* group.tap(player, '➕ Матч');
            expect(group.card().buttons.map(button => button.text)).toContain('📱 Anzeigetafel');
            expect(group.card().text).toContain('Wer hat gewonnen?');
            yield* group.tapCard(player, '🔴');
            expect(group.toast()).toBe('Gespeichert');
            expect(group.post().text).toContain('🔴 перемогли 🔵');
        })
    );

    it.effect('plays an evening without a network and delivers it once, even when answers get lost', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const { sessionId, admin, group, playerNumbered, people } = yield* postedNight(recorder, 'board-offline', {
                adminId: 701,
                teams: 3
            });
            const phone = phoneOf(playerNumbered(0), sessionId);
            yield* phone.sync();
            expect(group.post().buttons.some(button => isDefined(button.url))).toBe(false);
            yield* group.tap(playerNumbered(0), 'Мої голи');
            expect(group.card().buttons.some(button => isDefined(button.url))).toBe(false);
            yield* group.tap(playerNumbered(0), '➕ Матч');
            const card = recorder.calls.findLast(call => call.method === 'sendMessage');
            expect(recorded.keyboardOf(card?.payload.reply_markup).map(row => row.map(button => button.text))).toStrictEqual([
                ['🔴', '🤝', '🔵'],
                ['Рахунок №1', 'Інша пара'],
                ['📱 Табло наживо'],
                ['Закрити']
            ]);
            expect(group.card().buttons.at(-2)?.url).toBe(`https://t.me/test_bot?startapp=${toShortId(sessionId)}`);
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
            expect(alone).toStrictEqual(record);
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
            expect(group.post().text).not.toContain('🏆');
            const end = testClock.kickOff + 90 * 60_000;
            yield* testClock.setNow(end);
            yield* (yield* RecordPostService).repairPosts(new Date(end));
            expect(group.post().text).toContain('🏆 <b>🟢 Зелені</b>');
            expect(group.post().text).toContain('Голи: Bohdan');
        })
    );

    it.effect.each([true, false])('keeps the next pair after a shared match and retry with supportsOutcomes %s', supports =>
        recordTelegram(function* ({ recorder }) {
            const adminId = supports ? 711 : 718;
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, `board-${adminId}`, { adminId, teams: 3 });
            const phone = phoneOf(playerNumbered(0), sessionId, supports);
            yield* phone.sync();
            phone.goal(0);
            phone.end();
            yield* phone.sync();
            yield* group.tap(playerNumbered(1), '➕ Матч');
            yield* group.tapCard(playerNumbered(1), '🟢');
            phone.goal(1);
            phone.end();
            yield* phone.sync(true);
            yield* phone.sync();
            expect(phone.record().matches.map(match => match.score?.join(':'))).toEqual(['1:0', '0:1']);
            expect(phone.view()).toMatchObject({ teams: [3, 2], match: null });
        })
    );

    it.effect('shares scored and unscored matches without sending a false score to old phones', () =>
        recordTelegram(function* ({ recorder }) {
            const { answerBoard } = yield* BoardService;
            const gameRecordService = yield* GameRecordService;
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'board-mixed', {
                adminId: 705,
                teams: 3,
                rules: { winRule: WinRuleEnum.TWO_IN_A_ROW }
            });
            const player = playerNumbered(0);
            const phone = phoneOf(player, sessionId);
            yield* phone.sync();
            phone.goal(0);
            yield* phone.sync();
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🔴');
            yield* phone.sync();
            phone.goal(1);
            yield* phone.sync();
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🔴');
            expect(group.card().text).toContain('🟢 Зелені – 🔵 Сині');
            expect(group.card().buttons.map(button => button.text)).toStrictEqual([
                '🟢',
                '🤝',
                '🔵',
                'Рахунок №3',
                'Інша пара / 🗑',
                '↶ Скасувати 🔴 – 🟢',
                '📱 Табло наживо',
                'Закрити'
            ]);
            yield* phone.sync();
            expect(phone.view().teams).toStrictEqual([3, 2]);
            expect(phone.record()).toStrictEqual((yield* gameRecordService.load(sessionId)).record);
            expect(phone.record().matches.map(match => match.score)).toStrictEqual([[1, 0], null]);
            const old = yield* answerBoard({ initData: signed(player), gameId: toShortId(sessionId), mark: null, entries: [] });
            expect(old.answer.board?.entries.map(entry => entry.body.kind)).toStrictEqual(['goal', 'score', 'goal', 'remove']);
        })
    );

    it.effect('replaces a live 2:0 and a pending score with a settled draw on a released phone', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered, people } = yield* postedNight(recorder, 'board-legacy', { adminId: 710, teams: 3 });
            const player = playerNumbered(0);
            const phone = phoneOf(player, sessionId, false);
            yield* phone.sync();
            phone.goal(0);
            phone.goal(0);
            yield* phone.sync();
            const matchId = requiredId(phone.view().match?.id);
            expect(phone.view().score).toStrictEqual([2, 0]);
            const now = new Date(testClock.kickOff);
            const service = yield* GameRecordService;
            const score = { kind: 'score', matchId, field: 1, teams: [1, 2], goals: [2, 1] } as const;
            yield* service.addEntries({
                sessionId,
                now,
                personId: requiredId(people[1]),
                entries: [{ id: testId.entry(tap().newId()), happenedAt: now, body: score }]
            });
            yield* phone.sync();
            expect(phone.record().waiting).toHaveLength(1);
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🤝');
            yield* phone.sync();
            expect(phone.now().board?.entries.map(entry => entry.id)).toStrictEqual(
                (yield* service.load(sessionId)).entries.map(entry => entry.id)
            );
            expect(phone.record().matches).toHaveLength(0);
            expect(phone.record().waiting).toHaveLength(0);
            expect(phone.view().match).toBeNull();
            phone.goal(1);
            yield* phone.sync();
            expect(phone.view().score).toStrictEqual([0, 1]);
            expect(phone.view().match?.id).not.toBe(matchId);
            expect((yield* service.load(sessionId)).record.matches).toMatchObject([
                { id: matchId, winner: 0, score: null },
                { score: [0, 1] }
            ]);
        })
    );

    it.effect.each([4, 6])('agrees on the pair and wait flag on both pitches with %i teams', teams =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, `board-turn-${teams}`, {
                adminId: 710 + teams,
                teams,
                fieldsPlanned: 2,
                rules: { drawRule: DrawRuleEnum.BOTH_LEAVE }
            });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            if (teams === 6) {
                yield* group.tapCard(player, '🟢');
                yield* group.tapCard(player, '🟢');
                yield* group.tapCard(player, '1 🤝');
            } else {
                yield* group.tapCard(player, '🔴');
            }
            const phone = phoneOf(player, sessionId);
            yield* phone.sync();
            const first = phone.view(1);
            expect(first.waiting).toBe(teams === 4);
            expect(group.card().text.includes('Поле 1: чекаємо')).toBe(first.waiting);
            expect(first.teams).toStrictEqual(teams === 4 ? [1, 2] : [4, 5]);
            expect(phone.view(2).teams).toStrictEqual(teams === 4 ? [3, 4] : [3, 6]);
            const choices = group.card().buttons.flatMap(button => (button.callback_data?.includes(':v:') ? [button.callback_data] : []));
            expect(choices.some(data => data.includes(`:v:${first.teams.join('-')}:`))).toBe(!first.waiting);
            expect(choices.some(data => data.includes(`:v:${phone.view(2).teams.join('-')}:`))).toBe(true);
        })
    );

    it.effect('keeps the live goals when a proposed outcome is still awaiting review on a released phone', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'board-pending', { adminId: 717, teams: 3 });
            const phone = phoneOf(playerNumbered(0), sessionId, false);
            yield* phone.sync();
            phone.goal(0);
            yield* phone.sync();
            yield* group.tap(playerNumbered(1), '➕ Матч');
            yield* group.tapCard(playerNumbered(1), '🤝');
            yield* phone.sync();
            const entry = phone.now().board?.entries.at(-1);
            expect(entry?.body).toStrictEqual({ kind: 'decline', entryId: entry?.id });
            expect(phone.view().score).toStrictEqual([1, 0]);
        })
    );

    it.effect('sends sixty matches on two fields within the Telegram rich message limit', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, people, group } = yield* postedNight(recorder, 'record-sixty', { adminId: 517, teams: 6, fieldsPlanned: 2 });
            const now = new Date(testClock.kickOff);
            const entries = Array.from({ length: 60 }, (_, index) => {
                const pitch = index % 2 === 0 ? ({ field: 1, teams: [1, 2] } as const) : ({ field: 2, teams: [3, 4] } as const);
                return {
                    id: testId.entry(tap().newId()),
                    happenedAt: now,
                    body: { kind: 'score', matchId: testId.match(tap().newId()), ...pitch, goals: [12, 10] } as const
                };
            });
            yield* (yield* GameRecordService).addEntries({ sessionId, now, personId: requiredId(people[0]), entries });
            yield* (yield* RecordPostService).refreshPost(sessionId);
            const { text } = group.post();
            expect(text).toContain('<summary>Матчі (60)</summary>');
            expect(text.match(/Поле [12] · /gu)).toHaveLength(60);
            expect(text.length).toBeLessThanOrEqual(32_768);
        })
    );

    it.effect('shows all two-team matches and crowns the points leader even after losing the last one', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'board-series', { adminId: 706, teams: 2 });
            const phone = phoneOf(playerNumbered(0), sessionId);
            yield* phone.sync();
            for (const side of [0, 0, 1] as const) {
                phone.goal(side);
                phone.end();
            }
            yield* phone.sync();
            const end = testClock.kickOff + 90 * 60_000;
            yield* testClock.setNow(end);
            yield* (yield* RecordPostService).repairPosts(new Date(end));
            const { text } = group.post();
            expect(text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(text).toContain('<table>');
            expect(text).toContain('<details>');
            expect(text.split('🔴 <b>1:0</b> 🔵')).toHaveLength(3);
            expect(text).toContain('🔴 <b>0:1</b> 🔵');
        })
    );

    it.effect('keeps the live orientation when a manual pair lists the same teams backwards', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'board-reverse', { adminId: 707, teams: 3 });
            const player = playerNumbered(0);
            const phone = phoneOf(player, sessionId);
            yield* phone.sync();
            phone.choose([3, 1]);
            phone.goal(0);
            yield* phone.sync();
            const id = phone.view().match?.id;
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, 'Інша пара');
            yield* group.tapCard(player, '🔴 Червоні – 🟢 Зелені');
            yield* group.tapCard(player, 'Рахунок');
            yield* group.tapCard(player, '🔴 1:2 🟢');
            yield* phone.sync();
            expect(phone.record().matches).toMatchObject([{ id, teams: [3, 1], score: [2, 1], isFinal: true }]);
        })
    );

    it.effect('skips a superseded start on the card and the phone without removing it from corrections', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'board-superseded', { adminId: 708, teams: 3 });
            const player = playerNumbered(0);
            const phone = phoneOf(player, sessionId);
            const second = phoneOf(playerNumbered(1), sessionId);
            yield* phone.sync();
            yield* second.sync();
            phone.goal(0);
            yield* phone.sync();
            second.choose([3, 1]);
            second.goal(0);
            second.end();
            yield* second.sync();
            yield* phone.sync();
            expect(phone.record().matches).toHaveLength(2);
            expect(phone.view().teams).toStrictEqual([3, 2]);
            yield* group.tap(player, '➕ Матч');
            expect(group.card().buttons[0]?.callback_data).toContain(':v:3-2:');
            expect(group.card().text).toContain('Матч 3');
        })
    );

    it.effect('reserves the same incoming team on the phone and card during an unresolved draw', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'board-reserve', {
                adminId: 709,
                teams: 6,
                fieldsPlanned: 2
            });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '1 🤝');
            yield* group.tapCard(player, '🟢');
            const phone = phoneOf(player, sessionId);
            yield* phone.sync();
            expect(phone.view(2).teams).toStrictEqual([3, 6]);
            expect(group.card().buttons[2]?.callback_data).toContain(':v:3-6:');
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
            expect(first.record()).toStrictEqual(view.record);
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

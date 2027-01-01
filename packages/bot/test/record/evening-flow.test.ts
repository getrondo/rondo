import { layer, expect } from '@effect/vitest';
import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { countOf, GameRecordService, winnerOf } from '@rondo/core';
import { DbService, gameEntry } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { gameGroup } from '../@generic/util/game-group.util.ts';
import { matchNight } from '../@generic/util/match-night.util.ts';
import { openOverview } from '../@generic/util/open-overview.util.ts';

const vote = (pollId: string, id: number, optionIds: number[]) =>
    testClock.advanceNow(3000).pipe(
        Effect.andThen(
            deliver({
                poll_answer: {
                    poll_id: pollId,
                    user: { id, is_bot: false, first_name: `Player ${id % 100}` },
                    option_ids: optionIds,
                    option_persistent_ids: []
                }
            })
        )
    );

// The same numbers for the same seed, so a failing evening can be played again
const dice = (seed: number) => {
    let state = seed;

    return (sides: number) => {
        state = (state * 48_271) % 2_147_483_647;

        return state % sides;
    };
};

layer(MenuTestLayer, { timeout: 120_000, excludeTestServices: true })('an evening from the poll to the record', it => {
    it.effect('plays a whole evening: game, votes, teams, kick-off, record, correction and a late goal', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const groupId = -6101;
            const { communityId } = yield* seasonFixture.seedSeason('evening-whole', { groupChatId: groupId, adminId: 611 });
            const admin = conversation(recorder, adminNumbered(611));
            const group = gameGroup(recorder, groupId);
            const players = Array.from({ length: 14 }, (_, index) => 61_100 + index);
            const [first = 0, second = 0, third = 0] = players;

            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const pollId = recorded.lastPollId(recorder, groupId);

            for (const id of players) {
                yield* vote(pollId, id, [0]);
            }

            expect(group.post().text).toContain('✅ Граємо. Ще 1 на третю команду');
            yield* vote(pollId, 61_113, []);
            yield* vote(pollId, 61_112, [1]);
            yield* openOverview(admin);
            yield* admin.tap('✅ Надіслати в «Games»');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const sessionId = requiredId(game?.id);
            yield* runTeamsTick(new Date(testClock.kickOff - 60 * 60_000));
            expect(group.posts()).toBe(1);
            expect(group.post().text).toContain('Хто грає · 12');

            yield* testClock.setNow(testClock.kickOff);
            yield* runTeamsTick(new Date(testClock.kickOff + 90 * 60_000));
            yield* admin.tap('✅ Надіслати в «Games»');
            expect(recorded.pollsTo(recorder, groupId)).toHaveLength(1);
            expect(group.posts()).toBe(2);

            yield* testClock.setNow(testClock.kickOff + 2 * 60 * 60_000);
            const oldWinner = group.post().buttons[1]?.callback_data ?? '';
            yield* group.tap(first, 'Рахунок');
            yield* group.tapCard(first, '2');
            yield* group.tapCard(first, '1');
            expect(group.post().text).toContain('🏆 🔴 Червоні <b>2:1</b> 🔵 Сині');
            yield* group.tap(second, 'Мої голи');
            yield* group.tapCard(second, '2');
            yield* group.press(second, oldWinner, false);
            expect(group.post().text).toContain('🏆 🔴 Червоні <b>2:1</b> 🔵 Сині');
            yield* group.tap(second, 'Змінити рахунок');
            yield* group.tapCard(second, '1');
            yield* group.tapCard(second, '2');
            yield* group.tap(third, '⏳ Змінити рахунок?');
            yield* group.tapCard(third, 'Змінити');
            expect(group.post().text).toContain('🏆 🔵 Сині <b>2:1</b> 🔴 Червоні');

            // Somebody who took the vote back did not play
            yield* group.tap(61_113, 'Мої голи');
            expect(group.toast()).toContain('ті, хто грав');

            yield* testClock.setNow(testClock.kickOff + 26 * 60 * 60_000);
            yield* group.tap(third, 'Мої голи');
            yield* group.tapCard(third, '1');
            const view = yield* gameRecordService.load(sessionId);
            expect(view.players).toHaveLength(12);
            expect([...view.record.totals.values()].toSorted((left, right) => left - right)).toStrictEqual([1, 2]);
            expect(winnerOf(view)).toBe(2);
            expect(group.posts()).toBe(2);

            yield* testClock.setNow(testClock.kickOff + 31 * 24 * 60 * 60_000);
            yield* group.press(first, oldWinner, false);
            expect(winnerOf(yield* gameRecordService.load(sessionId))).toBe(2);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('stores a tap once when Telegram delivers the same update again', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* matchNight('evening-again', { adminId: 612, groupChatId: -6120, teams: 3 });
            const admin = conversation(recorder, adminNumbered(612));
            yield* runTeamsTick(new Date(testClock.kickOff + 90 * 60_000));
            yield* admin.tap('✅ Надіслати в «Games»');
            const group = gameGroup(recorder, -6120);
            yield* group.tap(61_200, '➕ Матч');
            const data = group.card().buttons[0]?.callback_data ?? '';
            const update = {
                update_id: 990_000,
                callback_query: {
                    id: 'again',
                    from: { id: 61_200, is_bot: false as const, first_name: 'P', language_code: 'ru' },
                    chat_instance: 'group',
                    data,
                    message: {
                        message_id: 7,
                        ephemeral_message_id: 5,
                        date: 0,
                        chat: { id: -6120, type: 'supergroup' as const, title: 'Games' }
                    }
                }
            };
            yield* deliver(update);
            expect(group.card().text).toContain('🔴 победили 🔵');
            expect(group.card().buttons.map(button => button.text)).toContain('Другая пара / 🗑');
            yield* deliver(update);
            expect(yield* db.select().from(gameEntry).where(eq(gameEntry.sessionId, sessionId))).toHaveLength(1);
        })
    );

    it.effect.each([
        { seed: 7, adminId: 613, teams: 3 },
        { seed: 2026, adminId: 614, teams: 2 }
    ])('survives a chaotic evening of random taps and failing edits (seed $seed)', ({ seed, adminId, teams }) =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const groupId = -adminId * 10;
            const { sessionId } = yield* matchNight(`evening-chaos-${seed}`, { adminId, groupChatId: groupId, teams });
            const admin = conversation(recorder, adminNumbered(adminId));
            const group = gameGroup(recorder, groupId);
            const roll = dice(seed);
            let holder = 0;
            yield* runTeamsTick(new Date(testClock.kickOff + 90 * 60_000));
            yield* admin.tap('✅ Надіслати в «Games»');
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            const before = recorder.calls.length;

            for (let turn = 0; turn < 90; turn += 1) {
                const isCard = holder !== 0 && roll(3) > 0;
                const player = isCard ? holder : adminId * 100 + roll(teams * 4);
                const { buttons } = isCard ? group.card() : group.post();
                const button = buttons[roll(buttons.length)];

                if (roll(5) === 0) {
                    recorder.failures.set('editMessageText', refusal('editMessageText', 'Too Many Requests', { error_code: 429 }));
                }

                yield* group.press(player, button?.callback_data ?? '', isCard);
                recorder.failures.delete('editMessageText');
                holder = player;
            }

            yield* runTeamsTick(new Date(testClock.kickOff + 60 * 60_000));

            const view = yield* gameRecordService.load(sessionId);
            const { text } = group.post();
            const calls = recorder.calls.slice(before);
            const data = calls.flatMap(({ payload }) =>
                recorded
                    .keyboardOf(payload.reply_markup)
                    .flat()
                    .map(button => button.callback_data ?? '')
            );
            const winner = winnerOf(view);

            expect(group.posts()).toBe(1);
            expect(calls.filter(({ method }) => method === 'answerCallbackQuery')).toHaveLength(90);
            expect(data.filter(entry => Buffer.byteLength(entry) > 64)).toStrictEqual([]);
            expect(view.entries.length).toBeGreaterThan(10);
            if (teams === 2 && isNotEmptyArray(view.record.matches)) {
                const [{ score }] = view.record.matches;
                expect(text).toContain(`<b>${score?.toSorted((left, right) => right - left).join(':')}</b>`);
            } else {
                expect(text.includes('🏆 <b>')).toBe(isDefined(winner));
            }
            expect(group.post().buttons.some(button => button.text.startsWith('⏳'))).toBe(isNotEmptyArray(view.record.waiting));

            const totals = view.players
                .map(({ personId, name }) => ({ name, goals: view.record.totals.get(personId) ?? 0 }))
                .filter(player => player.goals > 0)
                .toSorted((left, right) => right.goals - left.goals || left.name.localeCompare(right.name));
            const scorers = text.split('Голи: ')[1]?.split('</p>')[0] ?? '';
            const expected = totals.slice(0, 3).map(({ name, goals }) => `${name} ${goals}`);
            if (totals.length > 3) {
                expected.push(`ще ${countOf(LocaleEnum.UK, 'player', totals.length - 3)}`);
            }
            expect(scorers).toBe(expected.join(', '));
        })
    );
});

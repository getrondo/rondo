import { layer, expect } from '@effect/vitest';
import { DrawRuleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { GameRulesService, SessionService } from '@rondo/core';
import { DbService, session } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Option from 'effect/Option';

import { DialogService } from '../../src/dialog/service/dialog.service.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { matchNight } from '../@generic/util/match-night.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('rules confirmations', it => {
    it.effect('checks the queue again, asks about the new names, then sends one group message', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group, vote, chatId } = yield* listGame(recorder, 7830, 2);
            yield* vote(1, 'A');
            yield* vote(2, 'B');
            yield* vote(3, 'C');
            yield* vote(4, 'D');
            const mentions = () =>
                recorder.calls.filter(call => call.payload.chat_id === chatId && String(call.payload.text).includes('🎉'));
            yield* admin.tap('👥 Ліміт');
            yield* admin.tap('+1');
            expect(admin.screen().text).toContain('C зайде у склад.');
            yield* vote(3, 'C', { optionIds: [] });
            yield* admin.tap('Так, до 3 місць');
            expect(admin.screen().text).toContain('D зайде у склад.');
            expect(mentions()).toHaveLength(0);
            expect(group.post().text).toContain('Черга: D');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('Так, до 3 місць');
            expect(mentions()).toHaveLength(1);
            expect(mentions()[0]?.payload.text).toContain('ти в складі');
            expect(group.post().text).toContain('A, B, D');
            yield* admin.tap('👥 Ліміт');
            yield* admin.tap('+1');
            expect(admin.screen().text).toContain('3 з 4');
            expect(admin.screen().text).toContain('✓ 4 місця');
            expect(mentions()).toHaveLength(1);
        })
    );

    it.effect('names both players when a typed limit promotes two and allows backing out', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group, vote, chatId } = yield* listGame(recorder, 7831, 2);
            for (const [index, name] of ['A', 'B', 'C', 'D'].entries()) {
                yield* vote(index + 1, name);
            }
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('4');
            expect(admin.screen().text).toContain('C і D зайдуть у склад.');
            yield* admin.tap('Назад');
            expect(group.post().text).toContain('Черга: C, D');
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('4');
            yield* admin.tap('Так, до 4 місць');
            expect(admin.screen().text).toContain('Написав у «Games», що C і D у складі.');
            const mentions = recorder.calls.filter(call => call.payload.chat_id === chatId && String(call.payload.text).includes('🎉'));
            expect(mentions).toHaveLength(1);
            expect(mentions[0]?.payload.text).toContain('ви в складі');
            expect(mentions[0]?.payload.text).not.toContain('звільнилися');
        })
    );

    it.effect('reports an unconfirmed promotion notice without undoing the seat', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group, vote } = yield* listGame(recorder, 7834, 1);
            yield* vote(1, 'A');
            yield* vote(2, 'B');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('👥 Ліміт');
            yield* admin.tap('+1');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Bad Request: chat not found'));
            yield* admin.tap('Так, до 2 місць');
            expect(admin.screen().text).toContain('B у складі. Надсилання не підтверджено.');
            expect(admin.screen().text).not.toContain('Написав');
            expect(group.post().text).toContain('A, B');
        })
    );

    it.effect('asks before losing the minimum when nobody waits and reports the new numbers', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group, vote, sessionId } = yield* listGame(recorder, 7835, 22);
            const db = yield* DbService;
            yield* db.update(session).set({ customCapacity: false, capacityMin: 10 }).where(eq(session.id, sessionId));
            for (let index = 1; index <= 12; index += 1) {
                yield* vote(index, `Player ${index}`);
            }
            yield* admin.tap('2 поля');
            expect(admin.screen().text).toBe('2 поля · 12 з 44 · мінімум 20\nБракуватиме 8.');
            expect(group.post().text).toContain('12 з 22');
            yield* vote(13, 'Player 13');
            yield* admin.tap('Так, 2 поля');
            expect(admin.screen().text).toContain('⚠️ Дані змінилися');
            expect(admin.screen().text).toContain('2 поля · 13 з 44 · мінімум 20\nБракуватиме 7.');
            expect(group.post().text).toContain('13 з 22');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('Так, 2 поля');
            expect(admin.screen().text.split('\n')[0]).toBe('✓ 2 поля · 44 місця · мінімум 20');
            expect(admin.screen().text).toContain('ще 7 до мінімуму');
            expect(admin.screen().text).not.toContain('нічого не надіслано');
            expect(group.post().text).toContain('Ще 7, і граємо');
            yield* admin.tap('1 поле');
            expect(admin.screen().text).toContain('✓ 1 поле · 22 місця · мінімум 10');
        })
    );

    it.effect('accepts typed match lengths in a draft and on a posted game within the booking', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('typed-match', { adminId: 7836, groupChatId: -7836 });
            const admin = conversation(recorder, 7836);
            yield* admin.type('/newgame');
            yield* admin.tap('⚙️');
            yield* admin.tap('Один матч');
            expect(admin.screen().text).toContain('Один матч: обери або напиши хвилини, 1\u2060–\u206090');
            yield* admin.type('91 хв');

            expect(admin.screen().text).toContain('91 забагато. Від 1 до 90.');
            for (const input of ['10 хв', '10хв', '10 хвилин', '10 min', '10 minutes']) {
                yield* admin.type(input);
                expect(admin.screen().text).toContain('✓ ⏱ Один матч: 10 хв');
                expect(admin.screen().text).not.toContain('💡');
                yield* admin.tap('⚙️');
                yield* admin.tap('Один матч');
            }
            yield* admin.type('9');
            expect(admin.screen().text.split('\n').slice(-2)).toEqual(['✓ ⏱ Один матч: 9 хв', '<b>Пт 27.11 · 19:00–20:30</b>']);
            yield* admin.tap('✅ Надіслати');
            yield* admin.tap('⚙️');
            const previous = admin.screen().id;
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
            yield* admin.tap('Один матч');
            recorder.failures.delete('editMessageText');
            expect(admin.screen().id).not.toBe(previous);
            const dialogs = yield* DialogService;
            const saved = yield* dialogs.load(7836n, new Date(testClock.thursdayMorning));
            expect(Option.getOrNull(saved)?.messageId).toBe(admin.screen().id);
            expect(admin.labels().flat().slice(3, 6)).toEqual(['8 хв', '✓ 9 хв', '10 хв']);
            const savedButton = admin.screen();
            const old = savedButton.buttons.flat().find(button => button.text === '✓ 9 хв')?.callback_data ?? '';
            expect(old.endsWith(':v9')).toBe(true);
            yield* admin.type('0');
            expect(admin.screen().text).toContain('0 замало. Від 1 до 90.');
            for (const input of ['10 хв', '10хв', '10 хвилин', '10 min', '10 minutes']) {
                yield* admin.type(input);
                expect(admin.screen().text).toContain('✓ ⏱ Один матч: 10 хв');
                yield* admin.tap('⚙️');
                yield* admin.tap('Один матч');
            }
            yield* admin.press(old);
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toBe('Екран застарів');
            yield* admin.tap('Назад');
            yield* admin.tap('Один матч');
            yield* admin.type('11');
            expect(admin.screen().text).toContain('✓ ⏱ Один матч: 11 хв');
            yield* admin.tap('⚙️');
            yield* admin.tap('Один матч');
            expect(admin.labels().flat()).toContain('✓ 11 хв');
        })
    );

    it.effect('rejects a pitch change confirmed after kickoff even when the question opened before it', () =>
        recordTelegram(function* ({ recorder }) {
            const sessions = yield* SessionService;
            const db = yield* DbService;
            const { admin, sessionId, communityId, vote } = yield* listGame(recorder, 7839, 22);
            yield* db.update(session).set({ customCapacity: false, capacityMin: 10 }).where(eq(session.id, sessionId));
            for (let index = 1; index <= 10; index += 1) {
                yield* vote(index, `P${index}`);
            }
            const game = yield* sessions.require(communityId, sessionId);
            const kickoff = game.startsAt.getTime();
            yield* testClock.setNow(kickoff - 60_000);
            yield* admin.tap('2 поля');
            expect(admin.screen().text).toContain('Бракуватиме 10.');

            yield* testClock.setNow(kickoff + 60_000);
            yield* admin.tap('Так, 2 поля');
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toBe('Екран застарів');
            expect(yield* sessions.require(communityId, sessionId)).toMatchObject({
                fieldsPlanned: game.fieldsPlanned,
                capacityMin: 10,
                capacityMax: 22
            });
        })
    );

    it.effect('keeps a second admin’s manual limit before a pitch tap and during confirmation', () =>
        recordTelegram(function* ({ recorder }) {
            const sessions = yield* SessionService;
            const db = yield* DbService;
            for (const id of [7837, 7838]) {
                const { admin, sessionId, communityId, vote } = yield* listGame(recorder, id, 22);
                yield* db.update(session).set({ customCapacity: false, capacityMin: 10 }).where(eq(session.id, sessionId));
                const other = conversation(recorder, id + 100);
                yield* seasonFixture.grantOrganizer(communityId, id + 100);
                const card = admin.screen();
                if (id === 7838) {
                    for (let index = 1; index <= 10; index += 1) {
                        yield* vote(index, `P${index}`);
                    }
                    yield* admin.tap('2 поля');
                    expect(admin.screen().text).toContain('Бракуватиме 10.');
                }
                yield* other.type('/games');
                yield* other.tap('Пт 27.11 19:00');
                yield* other.tap('👥 Ліміт');
                yield* other.type('18');
                yield* other.tap('Змінити без повідомлення');
                if (id === 7838) {
                    yield* admin.tap('Так, 2 поля');
                    expect(admin.screen().text).toContain('Дані змінилися');
                    yield* admin.tap('Змінити без повідомлення');
                } else {
                    yield* admin.tapOn(card, '2 поля');
                }
                expect(yield* sessions.require(communityId, sessionId)).toMatchObject({
                    capacityMax: 18,
                    customCapacity: true,
                    fieldsPlanned: 2
                });
                yield* testClock.setNow(testClock.kickOff);
                yield* admin.tap('1 поле');
                expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toBe('Екран застарів');
                expect((yield* sessions.require(communityId, sessionId)).fieldsPlanned).toBe(2);
            }
        })
    );

    it.effect('shortens both match lengths when the booking shrinks before and after posting', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('shorten-matches', { adminId: 7841, groupChatId: -7841 });
            const [last] = yield* seasonFixture.gamesOn(communityId, '2026-11-20');
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            const previous = yield* sessions.require(communityId, requiredId(last?.id));
            yield* rules.setRules({ game: previous, teamCount: 2, patch: { minutes: 85 }, actorPersonId: null });
            const admin = conversation(recorder, 7841);
            yield* admin.type('/newgame');
            yield* admin.tap('⚙️');
            expect(admin.screen().text).toContain('<b>Правила на цю гру</b>');
            yield* admin.tap('Вся гра');
            yield* admin.tap('75 хв');
            expect(admin.screen().text).toContain('✓ 🕒 Вся гра: 75 хв');
            expect(admin.screen().text).not.toContain('матч теж');
            yield* admin.tap('⚙️');
            yield* admin.tap('Вся гра');
            yield* admin.tap('120 хв');
            yield* admin.tap('⚙️');
            yield* admin.tap('Один матч');
            yield* admin.type('100 хв');
            yield* admin.tap('⚙️');
            yield* admin.tap('Вся гра');
            yield* admin.tap('60 хв');
            expect(admin.screen().text).toContain('✓ Вся гра: 60 хв, матч теж 60 хв');
            expect(admin.labels().flat()).toContain('⚙️ 60 хв · матч 60′ · до 2 голів');
            yield* admin.tap('✅ Надіслати');
            const [posted] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const game = yield* sessions.require(communityId, requiredId(posted?.id));
            expect(yield* rules.settingsOf(game, 3)).toMatchObject({ duration: 60, minutes: 60, twoMinutes: 60 });
            yield* admin.tap('⚙️');
            yield* admin.tap('Вся гра');
            yield* admin.type('40 minutes');
            expect(admin.screen().text).toContain('✓ Вся гра: 40 хв, матч теж 40 хв');
            const current = yield* sessions.require(communityId, game.id);
            expect(yield* rules.settingsOf(current, 3)).toMatchObject({ duration: 40, minutes: 40, twoMinutes: 40 });
            expect(yield* rules.settingsOf(current, 2)).toMatchObject({ duration: 40, minutes: 40 });
        })
    );

    it.effect('only mentions a shorter match for the current number of teams', () =>
        recordTelegram(function* ({ recorder }) {
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            for (const teams of [3, 2]) {
                const adminId = 7842 + teams;
                const { communityId, sessionId } = yield* matchNight(`shorter-hidden-${teams}`, { teams, adminId, groupChatId: -adminId });
                const game = yield* sessions.require(communityId, sessionId);
                const patch = teams === 2 ? { minutes: 70, twoMinutes: 7 } : { minutes: 7, twoMinutes: 70 };
                yield* rules.setRules({ game, teamCount: null, patch, actorPersonId: null });
                const admin = conversation(recorder, adminId);
                yield* admin.type('/games');
                yield* admin.tap('Пт 27.11 19:00');
                yield* admin.tap('⚙️');
                yield* admin.tap('Вся гра');
                yield* admin.tap('60 хв');
                expect(admin.screen().text.split('\n')[0]).toBe('✓ 🕒 Вся гра: 60 хв');
                const current = yield* sessions.require(communityId, sessionId);
                expect((yield* rules.rulesOf(current, teams)).minutes).toBe(7);
                expect((yield* rules.rulesOf(current, teams === 2 ? 3 : 2)).minutes).toBe(60);
            }
        })
    );

    it.effect('lets a pair choose shorter matches then follow the booking again', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, communityId } = yield* matchNight('rules-short', { adminId: 7832, groupChatId: -7832, teams: 2 });
            const admin = conversation(recorder, 7832);
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            expect(admin.labels()).toContainEqual(['📣 Допис', '⚙️ Правила']);
            expect(admin.labels().flat()).not.toContain('✓ 1 поле');
            yield* admin.tap('⚙️ Правила');
            yield* admin.tap('⏱ Матч: уся гра');
            expect(admin.labels()[0]?.[0]).toBe('✓ Уся гра');
            yield* admin.tap('8 хв');
            expect(admin.screen().text).toContain('✓ ⏱ Один матч: 8 хв');
            yield* admin.tap('⚙️ Правила');
            yield* admin.tap('Один матч');
            yield* admin.tap('Уся гра');
            yield* admin.tap('⚙️');
            yield* admin.tap('Вся гра');
            yield* admin.type('125');
            expect(admin.screen().text).toContain('✓ 🕒 Вся гра: 125 хв');
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            const game = yield* sessions.require(communityId, sessionId);
            const current = yield* rules.rulesOf(game, 2);
            expect(current.minutes).toBe(125);
        })
    );

    it.effect('checks the effective draw rule and explains why the stored choice is unavailable', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, communityId } = yield* matchNight('rules-draw', { adminId: 7833, groupChatId: -7833, teams: 3 });
            const admin = conversation(recorder, 7833);
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            const game = yield* sessions.require(communityId, sessionId);
            yield* rules.setRules({ game, teamCount: 3, actorPersonId: null, patch: { drawRule: DrawRuleEnum.BOTH_LEAVE } });
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            yield* admin.tap('⚙️');
            yield* admin.tap('🤝 Нічия: камінь, ножиці, папір');
            expect(admin.labels().flat()).toContain('✓ ✊ Камінь, ножиці, папір');
            expect(admin.screen().text).toContain('«Ідуть обидві» — від 4 команд, тож зараз камінь, ножиці, папір.');
            const stored = yield* rules.rulesOf(game, 3);
            expect(stored.drawRule).toBe(DrawRuleEnum.BOTH_LEAVE);
        })
    );
});

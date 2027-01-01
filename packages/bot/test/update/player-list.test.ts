import { layer, expect } from '@effect/vitest';
import { SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import {
    PostDeliveryService,
    SeatService,
    PlayerListService,
    PersonService,
    PersonMergeService,
    ErasureService,
    TeamPreferenceService,
    SessionDeletionService
} from '@rondo/core';
import { DbService, gamePost, telegramPoll, session, GamePostKindEnum, LineupDeliveryStatusEnum } from '@rondo/db';
import { recordTelegram, refusal, interruptSend } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { RecordPostService } from '../../src/record/service/record-post.service.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { gameGroup } from '../@generic/util/game-group.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { playerData } from '../@generic/util/player-data.util.ts';

const openCard = Effect.fn('Test.openCard')(function* (admin: ReturnType<typeof conversation>) {
    yield* testClock.advanceNow(3000);
    yield* admin.type('/games');
    yield* admin.tap('Пт 27.11 19:00');
});

const removeGame = Effect.fn('Test.removeGame')(function* (admin: ReturnType<typeof conversation>) {
    yield* openCard(admin);
    yield* admin.tap('🗑 Видалити гру');
    yield* admin.tap('🗑 Видалити назавжди');
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('the list under a poll', it => {
    it.effect('edits one list through votes, the queue, a withdrawal and a larger limit', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, vote, admin, refs, chatId } = yield* listGame(recorder, 7101, 2);
            expect(group.post().text).toContain('Ще 2, і граємо');
            expect(group.post().buttons).toEqual([]);
            expect(refs.map(ref => ref.purpose).toSorted()).toEqual(['game_card', 'poll']);
            yield* vote(1, '<A> & @player');
            expect(group.post().text).toContain('&lt;A&gt; &amp; ＠player');
            expect(group.post().text).not.toContain('tg://');
            yield* vote(2, 'B');
            yield* vote(3, 'C');
            expect(group.post().text).toContain('✅ Повний склад');
            expect(group.post().text).toContain('⏳ Черга: C');
            yield* vote(1, '<A> & @player', { optionIds: [] });
            expect(group.post().text).toContain('<p>B, C</p>');
            expect(group.post().text).not.toContain('Черга');
            yield* vote(4, 'D');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('👥 Ліміт');
            yield* admin.tap('+1');
            expect(admin.screen().text).toContain('D зайде у склад. Напишу про це в «Games».');
            yield* admin.tap('Так, до 3 місць');
            expect(admin.screen().text).toContain('Написав у «Games», що D у складі.');
            expect(group.post().text).toContain('✅ Повний склад</b><br>Хто грає · 3 з 3');
            expect(group.post().text).toContain('B, C, D');
            expect(group.posts()).toBe(1);
            const edits = recorder.calls.filter(call => call.method === 'editMessageText' && call.payload.chat_id === chatId);
            expect(edits).toHaveLength(6);
            const card = refs.find(ref => Object.is(ref.purpose, 'game_card'));
            expect(card?.messageId).toEqual(expect.any(Number));
            expect(edits.every(call => call.payload.message_id === card?.messageId)).toBe(true);
        })
    );

    it.effect('moves both bounds in the preview and card and remembers the venue minimum', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('bounds', { groupChatId: -7102, adminId: 7102 });
            const admin = conversation(recorder, adminNumbered(7102));
            const raiseMinimum = () =>
                admin.press(
                    admin
                        .screen()
                        .buttons.find(row => row.some(button => button.text.includes('Мін.')))
                        ?.at(-1)?.callback_data ?? ''
                );
            yield* admin.type('/newgame');
            yield* admin.tap('Макс. 22');
            yield* admin.type('8');
            expect(admin.labels().flat()).toContain('Мін. 8');
            yield* raiseMinimum();
            expect(admin.labels().flat()).toContain('Макс. 9');
            yield* admin.tap('✅ Надіслати');
            yield* admin.tap('👥 Ліміт');
            yield* raiseMinimum();
            expect(admin.screen().text).toContain('Граємо від: 9 → 10');
            expect(admin.screen().text).toContain('Місць: 9 → 10');
            yield* admin.tap('Змінити без повідомлення');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('7');
            yield* admin.tap('Змінити без повідомлення');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            expect(game).toMatchObject({ capacityMin: 7, capacityMax: 7 });
            expect(gameGroup(recorder, -7102).post().text).toContain('Ще 7, і граємо');
            yield* admin.type('/newgame');
            yield* admin.tap('📍');
            yield* admin.tap('North Arena');
            expect(admin.labels().flat()).toContain('Мін. 7');
        })
    );

    it.effect('keeps votes on a failed edit and repairs it and the kick-off without another send', () =>
        recordTelegram(function* ({ recorder }) {
            const { repairPosts } = yield* RecordPostService;

            const postDeliveryService = yield* PostDeliveryService;
            const seatService = yield* SeatService;

            const { group, vote, sessionId } = yield* listGame(recorder, 7103, 10);
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Too Many Requests', { error_code: 429 }));
            yield* vote(1, 'First');
            recorder.failures.delete('editMessageText');
            expect((yield* seatService.roster(sessionId))[0]?.status).toBe('in');
            expect((yield* postDeliveryService.rowOf(sessionId, GamePostKindEnum.LIST))?.shown).toBeNull();
            yield* testClock.advanceNow(3000);
            yield* repairPosts(new Date(testClock.thursdayMorning + 60_000));
            expect(group.post().text).toContain('Ще 9, і граємо');
            yield* testClock.setNow(testClock.kickOff);
            yield* repairPosts(new Date(testClock.kickOff));
            expect(group.post().text).not.toContain('Ще');
            expect(group.post().text).toContain('First');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('releases interrupted edits and keeps an interrupted list send uncertain', () =>
        recordTelegram(function* ({ recorder }) {
            const { repairPosts } = yield* RecordPostService;

            const postDeliveryService = yield* PostDeliveryService;

            const { vote, sessionId, group } = yield* listGame(recorder, 7188, 10);
            yield* interruptSend(vote(1, 'First'), 'editMessageText');
            expect((yield* postDeliveryService.rowOf(sessionId, GamePostKindEnum.LIST))?.editingAt).toBeNull();
            yield* repairPosts(new Date(testClock.thursdayMorning + 6000));
            expect(group.post().text).toContain('First');
            expect(group.posts()).toBe(1);

            const { communityId } = yield* seasonFixture.seedSeason('list-interrupt', { groupChatId: -7189, adminId: 7189 });
            const admin = conversation(recorder, adminNumbered(7189));
            yield* admin.type('/newgame');
            yield* interruptSend(admin.tap('✅ Надіслати'), 'sendRichMessage');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            expect((yield* postDeliveryService.rowOf(requiredId(game?.id), GamePostKindEnum.LIST))?.status).toBe('uncertain');
        })
    );

    it.effect('recovers a killed edit and leaves a deleted list alone', () =>
        recordTelegram(function* ({ recorder }) {
            const { repairPosts } = yield* RecordPostService;

            const postDeliveryService = yield* PostDeliveryService;
            const db = yield* DbService;
            const { group, vote, sessionId } = yield* listGame(recorder, 7107, 10);
            yield* db
                .update(gamePost)
                .set({ editingAt: new Date(testClock.thursdayMorning) })
                .where(eq(gamePost.sessionId, sessionId));
            yield* vote(1, 'First');
            expect(group.post().text).not.toContain('First');
            yield* testClock.advanceNow(66_000);
            yield* repairPosts(new Date(testClock.thursdayMorning + 69_000));
            expect(group.post().text).toContain('First');
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
            yield* vote(2, 'Second');
            recorder.failures.delete('editMessageText');
            yield* vote(3, 'Third');
            yield* repairPosts(new Date(testClock.thursdayMorning + 120_000));
            expect((yield* postDeliveryService.rowOf(sessionId, GamePostKindEnum.LIST))?.status).toBe('refused');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('sends a refused first list once on the next vote or scheduled repair', () =>
        recordTelegram(function* ({ recorder }) {
            const { repairPosts } = yield* RecordPostService;
            const db = yield* DbService;
            for (const id of [7191, 7192]) {
                recorder.failures.set('sendRichMessage', refusal('sendRichMessage', 'Too Many Requests', { error_code: 429 }));
                const { vote, group, sessionId } = yield* listGame(recorder, id, 10);
                recorder.failures.delete('sendRichMessage');
                expect(group.posts()).toBe(0);
                if (id === 7191) {
                    yield* vote(1, 'First');
                    expect(group.post().text).toContain('First');
                } else {
                    yield* repairPosts(new Date(testClock.thursdayMorning));
                }
                expect(group.posts()).toBe(1);
                yield* vote(2, 'Second');
                yield* repairPosts(new Date(testClock.thursdayMorning + 60_000));
                expect(group.posts()).toBe(1);
                expect(group.post().text).toContain('Second');
                const posts = yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId));
                expect(posts).toMatchObject([{ status: 'sent' }]);
                expect(posts[0]?.messageId).toEqual(expect.any(Number));
            }
        })
    );

    it.effect('never retries an uncertain list send or rolls back its poll', () =>
        recordTelegram(function* ({ recorder }) {
            const { repairPosts } = yield* RecordPostService;

            const postDeliveryService = yield* PostDeliveryService;
            const seatService = yield* SeatService;

            recorder.failures.set('sendRichMessage', new Error('socket closed'));
            const { vote, sessionId, refs, chatId } = yield* listGame(recorder, 7104, 10);
            recorder.failures.delete('sendRichMessage');
            yield* vote(1, 'Still here');
            yield* repairPosts(new Date(testClock.thursdayMorning + 60_000));
            expect(refs.map(ref => ref.purpose)).toEqual(['poll']);
            expect((yield* postDeliveryService.rowOf(sessionId, GamePostKindEnum.LIST))?.status).toBe('uncertain');
            expect((yield* seatService.roster(sessionId))[0]?.displayName).toBe('Still here');
            expect(recorder.calls.filter(call => call.method === 'sendRichMessage' && call.payload.chat_id === chatId)).toHaveLength(1);
        })
    );

    it.effect('shows keepers outside the limit, replaces merged names and scrubs an erased player', () =>
        recordTelegram(function* ({ recorder }) {
            const playerListService = yield* PlayerListService;
            const seatService = yield* SeatService;
            const personService = yield* PersonService;
            const personMergeService = yield* PersonMergeService;
            const erasureService = yield* ErasureService;
            const db = yield* DbService;
            const { group, vote, sessionId, communityId } = yield* listGame(recorder, 7105, 2);
            yield* db
                .update(telegramPoll)
                .set({ options: ['in', 'gk', 'out'] })
                .where(eq(telegramPoll.sessionId, sessionId));
            yield* vote(1, 'Keeper', { optionIds: [1] });
            yield* vote(2, 'Field');
            expect(group.post().text).toContain('Хто грає · 1 з 2</p><p>Field<br>🧤 Keeper</p>');
            expect(group.post().text).toContain('🧤 Keeper');
            const personId = requiredId((yield* seatService.roster(sessionId))[1]?.personId);
            const intoPersonId = yield* personService.create({ communityId, displayName: 'Merged', actorPersonId: null });
            yield* testClock.advanceNow(3000);
            const merge = yield* playerListService.collect(
                personMergeService.merge({ communityId, fromPersonId: personId, intoPersonId, actorPersonId: null })
            );
            yield* playerListService.refreshLists(merge.lists);
            expect(group.post().text).toContain('Merged');
            yield* testClock.advanceNow(3000);
            const erased = yield* playerListService.collect(erasureService.erase({ communityId, personId: intoPersonId }));
            yield* playerListService.refreshLists(erased.lists);
            expect(group.post().text).not.toContain('Merged');
        })
    );

    it.effect('follows guests, removals, late arrivals and no-shows without revealing levels', () =>
        recordTelegram(function* ({ recorder }) {
            const teamPreferenceService = yield* TeamPreferenceService;
            const seatService = yield* SeatService;

            const { group, vote, sessionId, communityId, admin } = yield* listGame(recorder, 7106, 15);
            for (const [index, name] of ['Fox', 'Owl', 'Cat', 'Bat', 'Hen', 'Bee'].entries()) {
                yield* vote(index, name);
            }
            const personId = requiredId((yield* seatService.roster(sessionId))[0]?.personId);
            yield* teamPreferenceService.setSeedRating({ communityId, personId, level: 9, actorPersonId: null });
            yield* openEditor(admin);
            yield* testClock.advanceNow(3000);
            yield* admin.type('Fox +1');
            expect(group.post().text).toContain('Bee, Fox +1');
            expect(group.post().text).toContain('<p>Fox, Owl, Cat, Bat, Hen, Bee, Fox +1</p>');
            yield* testClock.advanceNow(3000);
            yield* admin.press(playerData(admin.screen(), 'Fox'));
            yield* admin.tap('🚫 Не грає');
            yield* admin.tap('🗑 Разом з гостями');
            expect(group.post().text).not.toContain('Fox');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('➕ Хтось прийшов');
            yield* admin.tap('Fox');
            expect(group.post().text).toContain('Fox');
            yield* testClock.setNow(testClock.kickOff);
            yield* openEditor(admin);
            yield* admin.press(playerData(admin.screen(), 'Owl'));
            yield* admin.tap('🚫 Не грає');
            yield* admin.tap('🚫 Не прийшов');
            expect(group.post().text).not.toContain('Owl');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('waits as long as Telegram asks before the next edit', () =>
        recordTelegram(function* ({ recorder }) {
            const postDeliveryService = yield* PostDeliveryService;

            const { group, vote, sessionId } = yield* listGame(recorder, 7108, 10);
            recorder.failures.set(
                'editMessageText',
                refusal('editMessageText', 'Too Many Requests', { error_code: 429, parameters: { retry_after: 120 } })
            );
            yield* vote(1, 'First');
            recorder.failures.delete('editMessageText');
            yield* vote(2, 'Second');
            expect(group.post().text).not.toContain('First');
            expect((yield* postDeliveryService.rowOf(sessionId, GamePostKindEnum.LIST))?.editingAt).toBeNull();
            yield* vote(3, 'Third', { optionIds: [0], elapsed: 120_000 });
            expect(group.post().text).toContain('First, Second, Third');
        })
    );

    it.effect('follows a new Telegram name', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, vote } = yield* listGame(recorder, 7109, 10);
            yield* vote(1, 'Old');
            yield* vote(1, 'New');
            expect(group.post().text).toContain('<p>New</p>');
        })
    );

    it.effect('marks the list of a deleted game as cancelled', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, admin, communityId } = yield* listGame(recorder, 7110, 10);
            yield* admin.tap('🗑 Видалити гру');
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toEqual([]);
            expect(group.post().text).toBe('<p><b>❌ Гру скасовано</b></p><p>Пт 27.11 19:00–20:30 · North Arena</p>');
        })
    );

    it.effect('deletes a game at the second try when Telegram had asked to wait', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, communityId } = yield* listGame(recorder, 7111, 10);
            const db = yield* DbService;
            const waiting = { nextEditAt: new Date(testClock.thursdayMorning + 60_000) };
            yield* db.update(gamePost).set(waiting);
            yield* admin.tap('🗑 Видалити гру');
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ status: 'open' }]);
            yield* testClock.advanceNow(60_000);
            yield* admin.tap('🗑 Видалити гру');
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toEqual([]);
        })
    );

    it.effect('opens the list again when a deletion fails, and deletes at the next try', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, admin, communityId } = yield* listGame(recorder, 7112, 10);
            recorder.failures.set(
                'editMessageText',
                refusal('editMessageText', 'Too Many Requests', { error_code: 429, parameters: { retry_after: 120 } })
            );
            const polls = recorder.calls.filter(call => call.method === 'stopPoll').length;
            yield* removeGame(admin);
            recorder.failures.delete('editMessageText');
            yield* testClock.advanceNow(120_000);
            expect(recorder.calls.filter(call => call.method === 'stopPoll')).toHaveLength(polls);
            recorder.failures.set('stopPoll', refusal('stopPoll', "Bad Request: message can't be edited"));
            yield* removeGame(admin);
            recorder.failures.delete('stopPoll');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ status: 'open' }]);
            expect(group.post().text).toContain('Ще 10, і граємо');
            yield* removeGame(admin);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toEqual([]);
            expect(group.post().text).toContain('❌ Гру скасовано');
        })
    );

    it.effect('refuses limits confirmed silently after somebody else changed them', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, communityId, sessionId } = yield* listGame(recorder, 7113, 10);
            const db = yield* DbService;
            for (const limits of [
                { capacityMin: 5, capacityMax: 5 },
                { capacityMin: 5, capacityMax: 40 }
            ]) {
                yield* openCard(admin);
                yield* admin.tap('👥 Ліміт');
                yield* admin.press(admin.screen().buttons[1]?.at(-1)?.callback_data ?? '');
                yield* db.update(session).set(limits).where(eq(session.id, sessionId));
                yield* admin.tap('Змінити без повідомлення');
                expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([limits]);
                expect(admin.screen().text).toContain(`Місць: ${limits.capacityMax} → `);
            }
        })
    );

    it.effect('keeps a game whose list is still on its way or was rate limited without a time', () =>
        recordTelegram(function* ({ recorder }) {
            const sessionDeletionService = yield* SessionDeletionService;
            const postDeliveryService = yield* PostDeliveryService;

            const { admin, communityId, sessionId } = yield* listGame(recorder, 7116, 10);
            const db = yield* DbService;
            const row = yield* postDeliveryService.rowOf(sessionId, GamePostKindEnum.LIST);
            const own = eq(gamePost.sessionId, sessionId);
            yield* db
                .update(gamePost)
                .set({ status: LineupDeliveryStatusEnum.CLAIMED, messageId: null, updatedAt: new Date(testClock.thursdayMorning) })
                .where(own);
            yield* removeGame(admin);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ status: 'open' }]);
            yield* db
                .update(gamePost)
                .set({ status: LineupDeliveryStatusEnum.SENT, messageId: row?.messageId ?? null })
                .where(own);
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Too Many Requests', { error_code: 429 }));
            yield* db.update(gamePost).set({ shown: null }).where(own);
            yield* testClock.advanceNow(3000);
            const failure = yield* sessionDeletionService
                .deleteGame({
                    communityId,
                    sessionId,
                    today: '2026-11-26',
                    actorPersonId: null,
                    approval: { _tag: 'mention' }
                })
                .pipe(Effect.flip);
            expect(failure).toMatchObject({ failure: { code: 'poll_not_closed' } });
            recorder.failures.delete('editMessageText');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ status: 'open' }]);
            yield* removeGame(admin);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toEqual([]);
        })
    );

    it.effect('refuses a change of a cancelled game from an old card and tells nobody', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, sessionId, chatId } = yield* listGame(recorder, 7114, 15);
            const db = yield* DbService;
            yield* testClock.advanceNow(3000);
            yield* admin.tap('👥 Ліміт');
            yield* admin.tap('−1');
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            yield* admin.tap('✅ Змінити й написати');
            const notices = recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === chatId);
            expect(notices).toEqual([]);
            expect(admin.screen().text).toContain('завершена або скасована');
        })
    );

    it.effect('shows the admin the queue in the order of the group', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, vote, admin } = yield* listGame(recorder, 7115, 1);
            yield* vote(1, 'A');
            yield* vote(2, 'B');
            yield* vote(3, 'C');
            yield* vote(2, 'B', { optionIds: [] });
            yield* vote(2, 'B');
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            expect(group.post().text).toContain('Черга: C, B');
            expect(admin.screen().text).toContain('C, B');
        })
    );
});

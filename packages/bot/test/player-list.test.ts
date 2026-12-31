import { expect, layer } from '@effect/vitest';
import { erasePerson } from '@rondo/core/people/erase-person';
import { createPerson, mergePeople } from '@rondo/core/people/people.service';
import { postRowOf } from '@rondo/core/record/deliver-post';
import { collectListUpdates, refreshLists } from '@rondo/core/signups/player-list';
import { rosterOf } from '@rondo/core/signups/signup.service';
import { setSeedRating } from '@rondo/core/teams/team.service';
import { telegramPoll } from '@rondo/db/schema/platform.schema';
import { gamePost } from '@rondo/db/schema/play.schema';
import { Db } from '@rondo/db/service/db.service';
import { makeRecorder, refusal } from '@rondo/telegram/testing/recording-telegram.layer';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { repairPosts } from '../src/jobs/record-posts';

import { conversation } from './support/conversation';
import { advanceNow, setNow } from './support/fixed-clock';
import { gameGroup } from './support/game-group';
import { listGame } from './support/list-game';
import { kickOff } from './support/match-night';
import { gamesOn, seedSeason, thursdayMorning } from './support/season';
import { openEditor, playerData } from './support/teams-screen';
import { adminNumbered, menuTestLayer } from './support/test-layer';

const recorder = makeRecorder();

layer(menuTestLayer(recorder), { timeout: 60_000, excludeTestServices: true })('the list under a poll', it => {
    it.effect('edits one list through votes, the queue, a withdrawal and a larger limit', () =>
        Effect.gen(function* () {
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
            yield* vote(1, '<A> & @player', []);
            expect(group.post().text).toContain('<p>B, C</p>');
            expect(group.post().text).not.toContain('Черга');
            yield* vote(4, 'D');
            yield* advanceNow(3000);
            yield* admin.tap('👥 Ліміт');
            yield* admin.tap('+1');
            yield* admin.tap('Змінити без повідомлення');
            expect(group.post().text).toContain('✅ Повний склад</b><br>Хто грає · 3 з 3');
            expect(group.post().text).toContain('B, C, D');
            expect(group.posts()).toBe(1);
            const edits = recorder.calls.filter(call => call.method === 'editMessageText' && call.payload.chat_id === chatId);
            expect(edits.every(call => call.payload.message_id === refs.find(ref => ref.purpose === 'game_card')?.messageId)).toBe(true);
        })
    );

    it.effect('moves both bounds in the preview and card and remembers the venue minimum', () =>
        Effect.gen(function* () {
            const { communityId } = yield* seedSeason('bounds', { groupChatId: -7102, adminId: 7102 });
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
            yield* advanceNow(3000);
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('7');
            yield* admin.tap('Змінити без повідомлення');
            const [game] = yield* gamesOn(communityId, '2026-11-27');
            expect(game).toMatchObject({ capacityMin: 7, capacityMax: 7 });
            expect(gameGroup(recorder, -7102).post().text).toContain('Ще 7, і граємо');
            yield* admin.type('/newgame');
            yield* admin.tap('📍');
            yield* admin.tap('North Arena');
            expect(admin.labels().flat()).toContain('Мін. 7');
        })
    );

    it.effect('keeps votes on a failed edit and repairs it and the kick-off without another send', () =>
        Effect.gen(function* () {
            const { group, vote, sessionId } = yield* listGame(recorder, 7103, 10);
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Too Many Requests', 429));
            yield* vote(1, 'First');
            recorder.failures.delete('editMessageText');
            expect((yield* rosterOf(sessionId))[0]?.status).toBe('in');
            expect((yield* postRowOf(sessionId, 'list'))?.shown).toBeNull();
            yield* advanceNow(3000);
            yield* repairPosts(new Date(thursdayMorning + 60_000));
            expect(group.post().text).toContain('Ще 9, і граємо');
            yield* setNow(kickOff);
            yield* repairPosts(new Date(kickOff));
            expect(group.post().text).not.toContain('Ще');
            expect(group.post().text).toContain('First');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('recovers a killed edit and leaves a deleted list alone', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { group, vote, sessionId } = yield* listGame(recorder, 7107, 10);
            yield* db
                .update(gamePost)
                .set({ editingAt: new Date(thursdayMorning) })
                .where(eq(gamePost.sessionId, sessionId));
            yield* vote(1, 'First');
            expect(group.post().text).not.toContain('First');
            yield* advanceNow(66_000);
            yield* repairPosts(new Date(thursdayMorning + 69_000));
            expect(group.post().text).toContain('First');
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
            yield* vote(2, 'Second');
            recorder.failures.delete('editMessageText');
            yield* vote(3, 'Third');
            yield* repairPosts(new Date(thursdayMorning + 120_000));
            expect((yield* postRowOf(sessionId, 'list'))?.status).toBe('refused');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('never retries an uncertain list send or rolls back its poll', () =>
        Effect.gen(function* () {
            recorder.failures.set('sendRichMessage', new Error('socket closed'));
            const { vote, sessionId, refs, chatId } = yield* listGame(recorder, 7104, 10);
            recorder.failures.delete('sendRichMessage');
            yield* vote(1, 'Still here');
            yield* repairPosts(new Date(thursdayMorning + 60_000));
            expect(refs.map(ref => ref.purpose)).toEqual(['poll']);
            expect((yield* postRowOf(sessionId, 'list'))?.status).toBe('uncertain');
            expect((yield* rosterOf(sessionId))[0]?.displayName).toBe('Still here');
            expect(recorder.calls.filter(call => call.method === 'sendRichMessage' && call.payload.chat_id === chatId)).toHaveLength(1);
        })
    );

    it.effect('shows keepers outside the limit, replaces merged names and scrubs an erased player', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { group, vote, sessionId, communityId } = yield* listGame(recorder, 7105, 2);
            yield* db
                .update(telegramPoll)
                .set({ options: ['in', 'gk', 'out'] })
                .where(eq(telegramPoll.sessionId, sessionId));
            yield* vote(1, 'Keeper', [1]);
            yield* vote(2, 'Field');
            expect(group.post().text).toContain('Хто грає · 1 з 2</p><p>Field<br>🧤 Keeper</p>');
            expect(group.post().text).toContain('🧤 Keeper');
            const personId = (yield* rosterOf(sessionId))[1]?.personId ?? '';
            const intoPersonId = yield* createPerson({ communityId, displayName: 'Merged', actorPersonId: null });
            yield* advanceNow(3000);
            const merge = yield* collectListUpdates(
                mergePeople({ communityId, fromPersonId: personId, intoPersonId, actorPersonId: null })
            );
            yield* refreshLists(merge.lists);
            expect(group.post().text).toContain('Merged');
            yield* advanceNow(3000);
            const erased = yield* collectListUpdates(erasePerson({ communityId, personId: intoPersonId }));
            yield* refreshLists(erased.lists);
            expect(group.post().text).not.toContain('Merged');
        })
    );

    it.effect('follows guests, removals, late arrivals and no-shows without revealing levels', () =>
        Effect.gen(function* () {
            const { group, vote, sessionId, communityId, admin } = yield* listGame(recorder, 7106, 15);
            for (const [index, name] of ['Fox', 'Owl', 'Cat', 'Bat', 'Hen', 'Bee'].entries()) {
                yield* vote(index, name);
            }
            const personId = (yield* rosterOf(sessionId))[0]?.personId ?? '';
            yield* setSeedRating({ communityId, personId, level: 9, actorPersonId: null });
            yield* openEditor(admin);
            yield* advanceNow(3000);
            yield* admin.type('Fox +1');
            expect(group.post().text).toContain('Bee, Fox +1');
            expect(group.post().text).toContain('<p>Fox, Owl, Cat, Bat, Hen, Bee, Fox +1</p>');
            yield* advanceNow(3000);
            yield* admin.press(playerData(admin.screen(), 'Fox'));
            yield* admin.tap('🚫 Не грає');
            yield* admin.tap('🗑 Разом з гостями');
            expect(group.post().text).not.toContain('Fox');
            yield* advanceNow(3000);
            yield* admin.tap('➕ Хтось прийшов');
            yield* admin.tap('Fox');
            expect(group.post().text).toContain('Fox');
            yield* setNow(kickOff);
            yield* openEditor(admin);
            yield* admin.press(playerData(admin.screen(), 'Owl'));
            yield* admin.tap('🚫 Не грає');
            yield* admin.tap('🚫 Не прийшов');
            expect(group.post().text).not.toContain('Owl');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('waits as long as Telegram asks before the next edit', () =>
        Effect.gen(function* () {
            const { group, vote, sessionId } = yield* listGame(recorder, 7108, 10);
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Too Many Requests', 429, 120));
            yield* vote(1, 'First');
            recorder.failures.delete('editMessageText');
            yield* vote(2, 'Second');
            expect(group.post().text).not.toContain('First');
            expect((yield* postRowOf(sessionId, 'list'))?.editingAt).toBeNull();
            yield* vote(3, 'Third', [0], 120_000);
            expect(group.post().text).toContain('First, Second, Third');
        })
    );

    it.effect('follows a new Telegram name', () =>
        Effect.gen(function* () {
            const { group, vote } = yield* listGame(recorder, 7109, 10);
            yield* vote(1, 'Old');
            yield* vote(1, 'New');
            expect(group.post().text).toContain('<p>New</p>');
        })
    );

    it.effect('marks the list of a deleted game as cancelled', () =>
        Effect.gen(function* () {
            const { group, admin, communityId } = yield* listGame(recorder, 7110, 10);
            yield* admin.tap('🗑 Видалити гру');
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* gamesOn(communityId, '2026-11-27')).toEqual([]);
            expect(group.post().text).toBe('<p><b>❌ Гру скасовано</b></p><p>Пт 27.11 19:00 · North Arena</p>');
        })
    );

    it.effect('deletes a game at the second try when Telegram had asked to wait', () =>
        Effect.gen(function* () {
            const { admin, communityId } = yield* listGame(recorder, 7111, 10);
            const db = yield* Db;
            const waiting = { nextEditAt: new Date(thursdayMorning + 60_000) };
            yield* db.update(gamePost).set(waiting);
            yield* admin.tap('🗑 Видалити гру');
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* gamesOn(communityId, '2026-11-27')).toMatchObject([{ status: 'open' }]);
            yield* advanceNow(60_000);
            yield* admin.tap('🗑 Видалити гру');
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* gamesOn(communityId, '2026-11-27')).toEqual([]);
        })
    );
});

import { layer, expect } from '@effect/vitest';
import { MembershipStatusEnum, SessionStatusEnum, SignupRoleEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { SessionService, TelegramAccountService } from '@rondo/core';
import { DbService, adminState, signup, telegramChat, community, roleGrant, session, importedPoll, gameOffer } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { runMaintenance } from '../../src/update/task/run-maintenance.task.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { silentModel } from '../@generic/constant/silent-model.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { BotTestLayer } from '../@generic/layer/bot-test.layer.ts';
import { offerSeason } from '../@generic/util/offer-season.util.ts';

const tick = Effect.fn('test.tick')(function* (time: number = testClock.thursdayMorning) {
    yield* TestClock.setTime(time);
    const now = yield* DateTime.nowAsDate;
    yield* runTeamsTick(now);
});

const receiptButtons = [['⚙️ Керувати грою'], ['🏠 Меню']];
const mutedButtons = [['🔔 Пропонувати звичні ігри'], ['🏠 Меню']];
const mondayOffer = Date.parse('2026-11-29T09:00:00Z');
const kickoff = Date.parse('2026-11-27T18:00:00Z');

layer(BotTestLayer(silentModel), { timeout: 60_000 })('usual game offers', it => {
    it.effect('posts Friday and Monday from private offers with one tap each', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers, polls, communityId, north, park } = yield* offerSeason(recorder, 8111);
            yield* tick(testClock.thursdayMorning - 1);
            expect(offers()).toHaveLength(0);
            yield* tick();
            yield* tick();
            expect(offers()).toHaveLength(1);
            expect(polls()).toHaveLength(0);
            expect(admin.screen().text).toContain('1 поле, 22 місця');
            expect(admin.screen().text).not.toContain('💡');
            expect(admin.labels()).toEqual([['✅ Надіслати в «Games»'], ['✏️ Змінити'], ['Більше не пропонувати']]);
            expect(admin.screen().text.startsWith('<b>Звична гра. Надіслати таке опитування?</b>\n<blockquote>')).toBe(true);
            expect(admin.screen().text).not.toContain('Опитування буде таким');
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(1);
            expect(admin.labels()).toEqual(receiptButtons);
            expect(admin.screen().text).toContain('🏁 Мінімум: 10 гравців');
            yield* admin.tap('⚙️ Керувати грою');
            expect(admin.labels().flat()).toContain('✖️ Скасувати гру');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([
                { venueId: north, fieldsPlanned: 1, capacityMax: 22 }
            ]);
            yield* tick(mondayOffer);
            expect(offers()).toHaveLength(2);
            expect(admin.screen().text).toContain('Пн 30.11 · 18:30');
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(2);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-30')).toMatchObject([{ venueId: park, capacityMax: 18 }]);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('edits the offered draft and posts the edited size within thirty minutes', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, polls, communityId } = yield* offerSeason(recorder, 8112);
            yield* tick();
            yield* admin.tap('✏️ Змінити');
            expect(admin.labels().flat()).not.toContain('Більше не пропонувати');
            expect(admin.screen().text).toContain('💡');
            yield* admin.tap('+1');
            expect(admin.screen().text).toContain('23 місця');
            yield* TestClock.setTime(testClock.thursdayMorning + 29 * 60_000);
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(1);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ capacityMax: 23 }]);
        })
    );

    it.effect('leaves an ignored offer alone and rejects its button at kickoff', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, polls, offers, communityId } = yield* offerSeason(recorder, 8113);
            yield* tick();
            const first = admin.screen();
            yield* tick(testClock.thursdayMorning + 3_600_000);
            yield* TestClock.setTime(kickoff);
            yield* admin.tapOn(first, '✅ Надіслати');
            expect(admin.screen().text).toBe('Час цієї гри вже минув, опитування не надіслано.');
            expect(admin.labels()).toEqual([['🏠 Меню']]);
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload).not.toHaveProperty('text');
            expect(offers()).toHaveLength(1);
            expect(polls()).toHaveLength(0);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toHaveLength(0);
        })
    );

    it.effect('opens the existing card on a late tap even when the venue differs', () =>
        recordTelegram(function* ({ recorder }) {
            const sessions = yield* SessionService;
            const { admin, polls, communityId, park } = yield* offerSeason(recorder, 8114);
            yield* tick();
            yield* sessions.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-11-27',
                localTime: '19:00',
                venueId: park,
                capacityMax: 18,
                title: null,
                actorPersonId: null
            });
            yield* TestClock.setTime(kickoff - 1);
            yield* admin.tap('✅ Надіслати');
            expect(admin.screen().text).toContain('На цей день гра вже є. Нового опитування не надіслано.');
            expect(admin.screen().text).toContain('Park Field');
            expect(admin.screen().text).toContain('Опитування ще немає');
            expect(admin.labels()).toEqual(receiptButtons);
            yield* admin.tap('⚙️ Керувати грою');
            expect(admin.labels().flat()).toContain('📣 Надіслати в «Games»');
            expect(polls()).toHaveLength(0);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toHaveLength(1);
        })
    );

    it.effect('keeps a manual draft intact before and after the offer', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers, polls } = yield* offerSeason(recorder, 8115);
            yield* TestClock.setTime(testClock.thursdayMorning);
            yield* admin.type('/newgame');
            yield* admin.tap('+1');
            yield* tick();
            yield* tick(testClock.thursdayMorning + 20 * 60_000);
            expect(offers()).toHaveLength(0);
            yield* tick(mondayOffer);
            expect(offers()).toHaveLength(1);
            const offer = admin.screen();
            yield* admin.type('/newgame');
            const manual = admin.screen();
            yield* admin.tapOn(offer, '✅ Надіслати');
            const receipt = admin.screen().text;
            expect(receipt).toContain('Гру створено');
            yield* admin.tapOn(offer, '✅ Надіслати');
            expect(admin.screen().text).toBe(receipt);
            expect(polls()).toHaveLength(1);
            yield* admin.tapOn(manual, '+1');
            expect(admin.screen().id).toBe(manual.id);
            expect(admin.labels().flat()).toContain('Макс. 19');
        })
    );

    it.effect('mutes offers from the preview and restores them in the private menu', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers } = yield* offerSeason(recorder, 8116);
            yield* tick();
            yield* admin.tap('Більше не пропонувати');
            expect(admin.labels()).toEqual(mutedButtons);
            expect(admin.screen().text).toContain('Добре, більше не пропонуватиму звичні ігри. /newgame працює як завжди.');
            yield* admin.type('/newgame');
            expect(admin.labels().flat()).toContain('✅ Надіслати в «Games»');
            yield* admin.tap('🏠 Меню');
            yield* tick(mondayOffer);
            expect(offers()).toHaveLength(1);
            yield* admin.tap('Пропонувати звичні ігри');
            yield* tick(mondayOffer);
            expect(offers()).toHaveLength(2);
        })
    );

    it.effect('mutes an untouched offer after kickoff and restores only that community in one tap', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers, polls } = yield* offerSeason(recorder, 8145);
            yield* tick();
            yield* TestClock.setTime(kickoff + 1);
            yield* admin.tap('Більше не пропонувати');
            expect(admin.labels()).toEqual(mutedButtons);
            yield* tick(mondayOffer);
            expect(offers()).toHaveLength(1);
            yield* admin.tap('🔔 Пропонувати звичні ігри');
            yield* tick(mondayOffer);
            expect(offers()).toHaveLength(2);
            expect(polls()).toHaveLength(0);
        })
    );

    it.effect('accepts a delivered offer after a lost response and posts only once', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers, polls, communityId } = yield* offerSeason(recorder, 8117);
            recorder.failures.set('sendMessage', new Error('socket hang up'));
            yield* tick();
            recorder.failures.delete('sendMessage');
            yield* tick();
            expect(offers()).toHaveLength(1);
            const buttons = recorded.keyboardOf(offers()[0]?.payload.reply_markup);
            const delivered = { id: 3301, text: '', buttons };
            yield* admin.tapOn(delivered, '✅ Надіслати');
            yield* admin.tapOn(delivered, '✅ Надіслати');
            expect(polls()).toHaveLength(1);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toHaveLength(1);
        })
    );

    it.effect('retries a refused offer after thirty minutes without creating a dialog', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { admin, polls } = yield* offerSeason(recorder, 8196);
            yield* tick();
            recorder.failures.set('sendPoll', refusal('sendPoll', 'Bad Request: cannot send'));
            yield* admin.tap('✅ Надіслати');
            expect(admin.labels().flat()).toContain('Більше не пропонувати');
            expect(yield* db.select().from(adminState).where(eq(adminState.tgUserId, 8196n))).toHaveLength(0);
            recorder.failures.delete('sendPoll');
            yield* TestClock.adjust('31 minutes');
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(2);
            expect(admin.labels()).toEqual(receiptButtons);
            expect(yield* db.select().from(adminState).where(eq(adminState.tgUserId, 8196n))).toHaveLength(0);
        })
    );

    it.effect('never retries a refused private offer', () =>
        recordTelegram(function* ({ recorder }) {
            const { offers } = yield* offerSeason(recorder, 8129);
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden: bot cannot start a conversation'));
            yield* tick();
            recorder.failures.delete('sendMessage');
            yield* tick();
            expect(offers()).toHaveLength(1);
        })
    );

    it.effect('lets a second offer arrive an hour after confirming the first', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers, polls } = yield* offerSeason(recorder, 8130, { mondayLead: 103.5 });
            yield* tick();
            expect(offers()).toHaveLength(1);
            yield* admin.tap('✅ Надіслати');
            yield* tick(testClock.thursdayMorning + 3_600_000);
            expect(offers()).toHaveLength(2);
            expect(admin.screen().text).toContain('Пн 30.11');
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(2);
        })
    );

    it.effect('expires an abandoned edit after thirty minutes and leaves the original claim spent', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers, polls } = yield* offerSeason(recorder, 8131);
            yield* tick();
            const offer = admin.screen();
            yield* admin.tap('✏️ Змінити');
            yield* admin.tap('З нуля');
            yield* admin.tap('Назад');
            expect(admin.screen().text).toContain('Пт 27.11');
            expect(admin.labels().flat()).not.toContain('Більше не пропонувати');
            yield* tick(testClock.thursdayMorning + 31 * 60_000);
            yield* admin.tap('✅ Надіслати');
            yield* admin.tapOn(offer, '✅ Надіслати');
            expect(offers()).toHaveLength(1);
            expect(polls()).toHaveLength(0);
        })
    );

    it.effect('leaves the offer editable after a manual draft wins the first edit', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, polls } = yield* offerSeason(recorder, 8132);
            yield* tick();
            const offer = admin.screen();
            yield* admin.type('/newgame');
            yield* admin.tap('↔️');
            const manual = admin.screen();
            yield* admin.tapOn(offer, '✏️ Змінити');
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toBe(
                'Щоб змінити цю гру, заверши чернетку на Пн 30.11 або закрий її кнопкою «🏠 Меню».'
            );
            yield* admin.tapOn(manual, '🕖 18:30');
            yield* admin.tapOn(offer, '✏️ Змінити');
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toBe(
                'Щоб змінити цю гру, заверши або закрий чернетку на Пн 30.11.'
            );
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('🏠 Меню');
            yield* admin.tapOn(offer, '✏️ Змінити');
            yield* admin.tap('+1');
            expect(admin.screen().text).toContain('23 місця');
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(1);
        })
    );

    it.effect('skips a moved game and a cancelled game on the same local day', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const moved = yield* offerSeason(recorder, 8133);
            const cancelled = yield* offerSeason(recorder, 8134);
            for (const season of [moved, cancelled]) {
                const id = yield* sessions.create({
                    communityId: season.communityId,
                    timezone: 'Europe/Vienna',
                    localDate: '2026-11-27',
                    localTime: '19:00',
                    venueId: season.north,
                    capacityMax: 22,
                    title: null,
                    actorPersonId: null
                });
                const patch =
                    season === moved
                        ? { startsAt: DateTime.toDate(DateTime.makeUnsafe(kickoff + 3_600_000)) }
                        : { status: SessionStatusEnum.CANCELLED };
                yield* db.update(session).set(patch).where(eq(session.id, id));
            }
            yield* tick();
            expect(moved.offers()).toHaveLength(0);
            expect(cancelled.offers()).toHaveLength(0);
        })
    );

    it.effect('skips a slot already posted by hand and never catches up a missed hour', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, offers, polls } = yield* offerSeason(recorder, 8122);
            yield* TestClock.setTime(testClock.thursdayMorning - 4 * 3_600_000);
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(1);
            yield* tick();
            yield* tick(mondayOffer + 4 * 3_600_000);
            expect(offers()).toHaveLength(0);
        })
    );

    it.effect('restores a second muted community by name after offer cleanup', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const first = yield* offerSeason(recorder, 8123);
            const second = yield* offerSeason(recorder, 8124);
            yield* seasonFixture.grantOrganizer(second.communityId, 8123);
            yield* db.update(community).set({ name: 'Парк', approverTgUserId: 8123n }).where(eq(community.id, second.communityId));
            yield* db.update(community).set({ name: 'Арена' }).where(eq(community.id, first.communityId));
            yield* db.update(telegramChat).set({ title: 'Арена' }).where(eq(telegramChat.communityId, first.communityId));
            yield* db.update(telegramChat).set({ title: 'Парк' }).where(eq(telegramChat.communityId, second.communityId));
            yield* tick();
            expect(first.offers()).toHaveLength(2);
            expect(second.offers()).toHaveLength(0);
            const offered = first.admin.seen().filter(message => message.text.includes('Звична гра.'));
            expect(offered).toHaveLength(2);
            for (const message of offered) {
                const name = message.buttons[0]?.[0]?.text.includes('Арена') ? 'Арена' : 'Парк';
                yield* first.admin.tapOn(message, `Не пропонувати для «${name}»`);
                expect(first.admin.screen().text).toContain(`для групи «${name}»`);
                expect(first.admin.labels()).toEqual(mutedButtons);
            }
            yield* TestClock.setTime(kickoff + 86 * 86_400_000);
            const now = yield* DateTime.nowAsDate;
            yield* runMaintenance(now);
            expect(yield* db.select().from(gameOffer).where(eq(gameOffer.tgUserId, 8123n))).toHaveLength(0);
            yield* TestClock.setTime(kickoff + 1);
            yield* first.admin.type('/menu');
            expect(
                first.admin
                    .labels()
                    .flat()
                    .filter(text => text.includes('Пропонувати'))
            ).toHaveLength(2);
            const earlierMenu = first.admin.screen();
            const defaultHome = earlierMenu.text;
            const other = defaultHome.includes('Арена') ? 'Парк' : 'Арена';
            yield* first.admin.tap(other);
            expect(first.admin.screen().text).toBe(defaultHome);
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toContain(other);
            yield* first.admin.tap('Нова гра');
            expect(first.admin.labels()[0]?.[0]).toContain(other === 'Парк' ? 'Арена' : 'Парк');
            yield* first.admin.tap('🏠 Меню');
            expect(first.admin.labels().flat().join(' ')).toContain(other === 'Парк' ? 'Арена' : 'Парк');
            yield* tick(mondayOffer);
            expect(first.offers()).toHaveLength(3);
            yield* first.admin.tap('✅ Надіслати');
            expect(second.polls()).toHaveLength(other === 'Парк' ? 1 : 0);
            expect(first.polls()).toHaveLength(other === 'Арена' ? 1 : 0);
            expect(first.admin.labels()).toEqual(receiptButtons);
            const target = other === 'Парк' ? second : first;
            const [game] = yield* seasonFixture.gamesOn(target.communityId, '2026-11-30');
            const accounts = yield* TelegramAccountService;
            for (const id of [8271n, 8272n]) {
                const personId = yield* accounts.syncMember(target.communityId, { id, firstName: 'Player' }, MembershipStatusEnum.ACTIVE);
                yield* db
                    .insert(signup)
                    .values({ sessionId: requiredId(game?.id), personId, role: SignupRoleEnum.FIELD, status: SignupStatusEnum.IN });
            }
            yield* first.admin.tap('⚙️ Керувати грою');
            expect(first.admin.screen().text).toContain(other);
            const card = first.admin.screen();
            yield* first.admin.tap('👕 Склади');
            expect(first.admin.screen().text).toContain('Склади: Пн 30.11');
            yield* first.admin.tapOn(card, '🕖 Час');
            expect(first.admin.labels().flat()).toContain('⬅️ Назад');

            yield* first.admin.type('/menu');
            const menu = first.admin.screen();
            yield* tick();
            yield* first.admin.tap('✏️ Змінити');
            yield* first.admin.tapOn(menu, 'Нова гра');
            yield* first.admin.tap('▶️ Продовжити');
            expect(first.admin.labels()[0]?.[0]).toContain(other);
            yield* first.admin.tap('📍 North Arena');
            yield* first.admin.tap('➕ Нове місце');
            yield* db.delete(roleGrant).where(eq(roleGrant.communityId, target.communityId));
            yield* first.admin.type('River Court');
            expect(first.admin.screen().text).toContain('Ти більше не адміністратор');
            yield* first.admin.tapOn(earlierMenu, 'Нова гра');
            yield* first.admin.tap('▶️ Продовжити');
            expect(first.admin.screen().text).toContain('Ти більше не адміністратор');
            const [state] = yield* db.select().from(adminState).where(eq(adminState.tgUserId, 8123n));
            expect(state?.communityId).toBe(target.communityId);
            expect(JSON.stringify(state?.draft)).not.toContain('River Court');
        })
    );

    it.effect('skips two polls and the first run more than three hours after the usual time', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId, offers } = yield* offerSeason(recorder, 8125);
            yield* db.delete(importedPoll).where(eq(importedPoll.communityId, communityId));
            yield* tick();
            expect(offers()).toHaveLength(0);
            const late = yield* offerSeason(recorder, 8126);
            yield* tick(testClock.thursdayMorning + 3 * 3_600_000 + 1);
            expect(late.offers()).toHaveLength(0);
        })
    );

    it.effect('offers imported games without prior dialog and skips inactive or revoked communities', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const imported = yield* offerSeason(recorder, 8118, { imported: true });
            const inactive = yield* offerSeason(recorder, 8119);
            const revoked = yield* offerSeason(recorder, 8121);
            yield* db.update(community).set({ liveSince: null }).where(eq(community.id, inactive.communityId));
            yield* db.delete(roleGrant).where(eq(roleGrant.communityId, revoked.communityId));
            yield* tick();
            expect(inactive.offers()).toHaveLength(0);
            expect(revoked.offers()).toHaveLength(0);
            expect(imported.offers()).toHaveLength(1);
            yield* imported.admin.tap('✅ Надіслати');
            expect(imported.polls()).toHaveLength(1);
        })
    );

    it.effect('requires both the original recipient and the current approver', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const first = yield* offerSeason(recorder, 8135);
            const second = yield* offerSeason(recorder, 8136);
            yield* seasonFixture.grantOrganizer(first.communityId, 8136);
            yield* tick();
            const offer = first.admin.screen();
            yield* db.update(community).set({ approverTgUserId: 8136n }).where(eq(community.id, first.communityId));
            yield* first.admin.tapOn(offer, '✅ Надіслати');
            yield* second.admin.tapOn(offer, '✅ Надіслати');
            expect(first.polls()).toHaveLength(0);
            expect(second.polls()).toHaveLength(0);
            expect(yield* seasonFixture.gamesOn(first.communityId, '2026-11-27')).toHaveLength(0);
        })
    );

    it.effect('restores a refused poll beside another draft but leaves an uncertain one spent', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, polls } = yield* offerSeason(recorder, 8140);
            yield* tick();
            const offer = admin.screen();
            yield* admin.type('/newgame');
            const manual = admin.screen();
            recorder.failures.set('sendPoll', refusal('sendPoll', 'Bad Request: cannot send'));
            yield* admin.tapOn(offer, '✅ Надіслати');
            expect(admin.labels()).toEqual([['✅ Надіслати в «Games»'], ['✏️ Змінити'], ['Більше не пропонувати']]);
            recorder.failures.set('sendPoll', new Error('socket hang up'));
            yield* admin.tapOn(offer, '✅ Надіслати');
            recorder.failures.delete('sendPoll');
            expect(admin.labels()).toEqual([]);
            yield* admin.tapOn(offer, '✅ Надіслати');
            expect(polls()).toHaveLength(2);
            yield* admin.tapOn(manual, '+1');
            expect(admin.screen().text).toContain('23 місця');
        })
    );
});

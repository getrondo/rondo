import { expect, layer } from '@effect/vitest';
import { MembershipStatusEnum, SessionStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { PersonMergeService, SeatService, SignupNoticeService, SignupService, TelegramAccountService } from '@rondo/core';
import {
    DbService,
    requireStored,
    session,
    signup,
    signupNotice,
    signupPreference,
    team,
    teamMember,
    teamDraft,
    telegramPoll
} from '@rondo/db';
import { recordTelegram, refusal, type TelegramRecorderInterface } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { SignupDeliveryService } from '../../src/notice/service/signup-delivery.service.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { holdReply } from '../@generic/util/hold-reply.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { nextPoll } from '../@generic/util/next-poll.util.ts';
import { signupPlayer } from '../@generic/util/signup-player.util.ts';

const friday = 'Граю щоп’ятниці';
const call = 'Клич, коли';
const due = Date.parse('2026-11-27T15:00:00Z');
const kickoff = due + 3 * 3_600_000;
const limited = refusal('sendMessage', 'Too many requests', { error_code: 429 });
const weekly = Effect.fn('Test.weekly')(function* (recorder: TelegramRecorderInterface, id: number, count = 1) {
    const seed = yield* seasonFixture.seedSeason(`notice-claims-${id}`, { adminId: id, groupChatId: -id });
    const players = [];
    for (let index = 1; index <= count; index += 1) {
        const player = yield* signupPlayer(recorder, seed.communityId, id * 100 + index);
        yield* player.tap(friday);
        players.push(player);
    }
    const sessionId = yield* nextPoll(seed, id, 0);
    const player = yield* requireStored(players[0]);
    return { ...seed, players, player, sessionId };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('signup claims', it => {
    it.effect('checks the fifth recipient after four sends are already in flight', () =>
        recordTelegram(function* ({ recorder }) {
            const delivery = yield* SignupDeliveryService;
            const { players, sessionId, communityId } = yield* weekly(recorder, 8611, 5);
            const finish = yield* holdReply('sendMessage', delivery.enroll(sessionId));
            const last = yield* requireStored(players.at(-1));
            yield* (yield* TelegramAccountService).syncMember(
                communityId,
                { id: BigInt(last.user.id), firstName: 'Left' },
                MembershipStatusEnum.LEFT
            );
            yield* finish();
            expect(last.seen()).toHaveLength(1);
            expect(players.filter(row => row.seen().length === 2)).toHaveLength(4);
        })
    );

    it.effect('uses the new kickoff for weekly delivery and honors a skip after a second time change', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const notices = yield* SignupNoticeService;
            const delivery = yield* SignupDeliveryService;
            const seats = yield* SeatService;
            const { player, sessionId } = yield* weekly(recorder, 8612);
            yield* notices.catchUp(sessionId, new Date(due));
            const move = (minutes: number) =>
                db
                    .update(session)
                    .set({ startsAt: new Date(kickoff + minutes * 60_000), endsAt: null })
                    .where(eq(session.id, sessionId));
            yield* move(15);
            yield* delivery.deliver(sessionId);
            expect(player.screen().text).toContain('19:15');
            yield* db
                .update(session)
                .set({ startsAt: new Date(kickoff + 86_400_000), localDate: '2026-11-28' })
                .where(eq(session.id, sessionId));
            yield* player.tap('Пропустити');
            expect(player.screen().text).toContain('Наступної п’ятниці запишу тебе знову.');
            expect(yield* seats.taken(sessionId)).toBe(0);
        })
    );

    it.effect('retains the weekly seat and retries a rate limited note', () =>
        recordTelegram(function* ({ recorder }) {
            const delivery = yield* SignupDeliveryService;
            const seats = yield* SeatService;
            const { player, sessionId } = yield* weekly(recorder, 8613);
            recorder.failures.set('sendMessage', limited);
            yield* delivery.enroll(sessionId);
            recorder.failures.clear();
            expect(yield* seats.taken(sessionId)).toBe(1);
            yield* delivery.tick(new Date(due));
            expect(player.screen().text).toContain('Ти в складі');
        })
    );

    it.effect('reoffers a rate limited organizer prompt', () =>
        recordTelegram(function* ({ recorder }) {
            const delivery = yield* SignupDeliveryService;
            const { admin, communityId } = yield* listGame(recorder, 8614, 10);
            const player = yield* signupPlayer(recorder, communityId, 861_401);
            yield* player.tap(call);
            yield* testClock.setNow(due);
            recorder.failures.set('sendMessage', limited);
            yield* delivery.tick(new Date(due));
            recorder.failures.clear();
            yield* delivery.tick(new Date(due + 3_600_000));
            expect(admin.labels().flat()).toContain('✅ Покликати помічників');
        })
    );

    it.effect('defers a rate limited invitation and tells the organizer it is pending', () =>
        recordTelegram(function* ({ recorder }) {
            const delivery = yield* SignupDeliveryService;
            const { admin, communityId } = yield* listGame(recorder, 8615, 10);
            const player = yield* signupPlayer(recorder, communityId, 861_501);
            yield* player.tap(call);
            yield* testClock.setNow(due);
            yield* admin.type('/games');
            recorder.failures.set('sendMessage', limited);
            yield* admin.tap('Покликати');
            recorder.failures.clear();
            expect(admin.screen().text).toContain('Надсилаю запрошення');
            yield* delivery.tick(new Date(due + 3_600_000));
            expect(player.screen().text).toContain('Виручиш');
        })
    );

    it.effect('keeps unsent pause switches until the next four messages can start', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const delivery = yield* SignupDeliveryService;
            const signups = yield* SignupService;
            const { players, communityId, sessionId } = yield* weekly(recorder, 8616, 6);
            yield* delivery.enroll(sessionId);
            for (const player of players) {
                yield* signups.toggleNoShow({ sessionId, communityId, actorPersonId: null }, player.personId);
            }
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            const finish = yield* holdReply('sendMessage', delivery.tick(new Date(testClock.kickOff)));
            const remaining = yield* db.select().from(signupPreference).where(eq(signupPreference.communityId, communityId));
            yield* finish();
            expect(remaining).toHaveLength(2);
            expect(players.filter(row => row.screen().text.includes('Минулої гри'))).toHaveLength(6);
        })
    );

    it.effect('leaves old absences outside the pause window', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const delivery = yield* SignupDeliveryService;
            const { player, communityId, sessionId } = yield* weekly(recorder, 8617);
            yield* delivery.enroll(sessionId);
            yield* (yield* SignupService).toggleNoShow({ sessionId, communityId, actorPersonId: null }, player.personId);
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* delivery.tick(new Date(kickoff + 181 * 86_400_000));
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.communityId, communityId))).toHaveLength(1);
        })
    );

    it.effect('shows the organizer the poll receipt before private messages finish', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('notice-admin-first', { adminId: 8618, groupChatId: -8618 });
            const admin = conversation(recorder, 8618);
            const player = yield* signupPlayer(recorder, communityId, 861_801);
            yield* player.tap(friday);
            yield* admin.type('/newgame');
            const preview = admin.screen().text;
            const finish = yield* holdReply('sendMessage', admin.tap('✅ Надіслати'));
            const visible = admin.screen().text;
            yield* finish();
            expect(visible).not.toBe(preview);
            expect(visible).toBe(admin.screen().text);
        })
    );

    it.effect('excludes a weekly player already covered by the published squad', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { player, sessionId } = yield* weekly(recorder, 8619);
            const { personId } = player;
            yield* db.insert(signup).values({ sessionId, personId, status: SignupStatusEnum.OUT, updatedAt: new Date(due - 1000) });
            const [published] = yield* db
                .insert(team)
                .values({ sessionId, ordinal: 1, publishedAt: new Date(due) })
                .returning();
            yield* db.insert(teamMember).values({ teamId: yield* requireStored(published?.id), sessionId, personId });
            yield* (yield* SignupDeliveryService).enroll(sessionId);
            expect(yield* db.select().from(signupNotice).where(eq(signupNotice.sessionId, sessionId))).toHaveLength(0);
            expect(player.seen()).toHaveLength(1);
        })
    );

    it.effect('retires unclaimed notices after a vote or an opt-out or a closed poll', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const notices = yield* SignupNoticeService;
            const { player, players, sessionId } = yield* weekly(recorder, 8620, 3);
            const now = new Date(due);
            yield* notices.catchUp(sessionId, now);
            const keys = yield* notices.pending(sessionId);
            yield* deliver({ poll_answer: { poll_id: sessionId, user: player.user, option_ids: [0], option_persistent_ids: [] } });
            const other = yield* requireStored(players[1]);
            yield* other.tap(friday);
            for (const key of keys.slice(0, 2)) {
                expect(yield* notices.start(key, now)).toBeNull();
            }
            yield* db.update(telegramPoll).set({ closedAt: now }).where(eq(telegramPoll.sessionId, sessionId));
            expect(yield* notices.start(yield* requireStored(keys[2]), now)).toBeNull();
            expect(yield* notices.pending(sessionId)).toHaveLength(0);
        })
    );

    it.effect('retires a moved helper offer so another volunteer can be asked', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const notices = yield* SignupNoticeService;
            const { sessionId, communityId } = yield* listGame(recorder, 8621, 10);
            const first = yield* signupPlayer(recorder, communityId, 862_101);
            yield* first.tap(call);
            const approval = { tgUserId: 8621n, count: 1 };
            const now = new Date(due + 60_000);
            yield* notices.claim(sessionId, now, approval);
            const [key] = yield* notices.pending(sessionId);
            yield* db
                .update(session)
                .set({ startsAt: new Date(kickoff + 60_000), endsAt: null })
                .where(eq(session.id, sessionId));
            expect(yield* notices.start(yield* requireStored(key), now)).toBeNull();
            const second = yield* signupPlayer(recorder, communityId, 862_102);
            yield* second.tap(call);
            yield* notices.claim(sessionId, now, approval);
            expect((yield* notices.pending(sessionId)).map(row => row.personId)).toEqual([second.personId]);
        })
    );

    it.effect('marks a team draft after seating and before acknowledging a private skip', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const delivery = yield* SignupDeliveryService;
            const { sessionId, communityId, player } = yield* weekly(recorder, 8622);
            yield* db.insert(teamDraft).values({ sessionId, communityId, state: {}, version: 1 });
            const changed = () => db.select({ at: teamDraft.changedAt }).from(teamDraft).where(eq(teamDraft.sessionId, sessionId));
            const finish = yield* holdReply('sendMessage', delivery.enroll(sessionId));
            const joined = yield* changed();
            yield* finish();
            expect(joined[0]?.at).toEqual(new Date(testClock.thursdayMorning));
            yield* testClock.setNow(due);
            const acknowledge = yield* holdReply('answerCallbackQuery', player.tap('Пропустити'));
            const skipped = yield* changed();
            yield* acknowledge();
            expect(skipped[0]?.at).toEqual(new Date(due));
        })
    );

    it.effect('keeps a later poll vote in control of a weekly seat after merging', () =>
        recordTelegram(function* ({ recorder }) {
            const delivery = yield* SignupDeliveryService;
            const { sessionId, player, communityId } = yield* weekly(recorder, 8623);
            yield* delivery.enroll(sessionId);
            const note = player.screen();
            yield* deliver({ poll_answer: { poll_id: sessionId, user: player.user, option_ids: [0], option_persistent_ids: [] } });
            const target = yield* signupPlayer(recorder, communityId, 862_302);
            yield* (yield* PersonMergeService).merge({
                communityId,
                fromPersonId: player.personId,
                intoPersonId: target.personId,
                actorPersonId: null
            });
            yield* player.tapOn(note, 'Пропустити');
            expect(yield* (yield* SeatService).taken(sessionId)).toBe(1);
        })
    );

    it.effect('allows skipping a delivered automatic seat after a merge', () =>
        recordTelegram(function* ({ recorder }) {
            const { player, sessionId, communityId } = yield* weekly(recorder, 8624);
            yield* (yield* SignupDeliveryService).enroll(sessionId);
            const note = player.screen();
            const target = yield* signupPlayer(recorder, communityId, 862_402);
            yield* (yield* PersonMergeService).merge({
                communityId,
                fromPersonId: player.personId,
                intoPersonId: target.personId,
                actorPersonId: null
            });
            yield* player.tapOn(note, 'Пропустити');
            expect(yield* (yield* SeatService).taken(sessionId)).toBe(0);
        })
    );

    it.effect('asks the next volunteer after a delivered invitation for an earlier kickoff', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId, communityId, admin } = yield* listGame(recorder, 8625, 10);
            const first = yield* signupPlayer(recorder, communityId, 862_501);
            yield* first.tap(call);
            yield* testClock.setNow(due);
            yield* admin.type('/games');
            yield* admin.tap('Покликати');
            const second = yield* signupPlayer(recorder, communityId, 862_502);
            yield* second.tap(call);
            yield* db
                .update(session)
                .set({ startsAt: new Date(kickoff - 60_000), endsAt: null })
                .where(eq(session.id, sessionId));
            yield* admin.type('/games');
            yield* admin.tap('Покликати');
            expect(second.screen().text).toContain('18:59');
            expect(first.seen()).toHaveLength(2);
            yield* first.tap('✅ Граю');
            expect(first.screen().text).toContain('Час гри змінився.');
            expect(yield* (yield* SeatService).taken(sessionId)).toBe(0);
        })
    );

    it.effect('keeps the automatic skip button and the target switch when two weekly notices merge', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { player, players, sessionId, communityId } = yield* weekly(recorder, 8626, 2);
            const target = yield* requireStored(players[1]);
            yield* db.update(session).set({ capacityMax: 1 }).where(eq(session.id, sessionId));
            yield* (yield* SignupDeliveryService).enroll(sessionId);
            const note = player.screen();
            expect(target.screen().text).toContain('Щоб стати в чергу');
            yield* (yield* PersonMergeService).merge({
                communityId,
                fromPersonId: player.personId,
                intoPersonId: target.personId,
                actorPersonId: null
            });
            yield* player.tapOn(note, 'Пропустити');
            expect(yield* (yield* SeatService).taken(sessionId)).toBe(0);
            const switches = yield* db.select().from(signupPreference).where(eq(signupPreference.communityId, communityId));
            expect(switches.map(row => row.tgUserId)).toEqual([BigInt(target.user.id)]);
        })
    );

    it.effect('finds a rate limit and a refusal by recipient across a merge', () =>
        recordTelegram(function* ({ recorder }) {
            const notices = yield* SignupNoticeService;
            const { player, sessionId, communityId } = yield* weekly(recorder, 8627);
            const now = new Date(due);
            yield* notices.catchUp(sessionId, now);
            const [key] = yield* notices.pending(sessionId);
            const first = yield* requireStored(yield* notices.start(yield* requireStored(key), now));
            const target = yield* signupPlayer(recorder, communityId, 862_702);
            const merge = yield* PersonMergeService;
            yield* merge.merge({ communityId, fromPersonId: player.personId, intoPersonId: target.personId, actorPersonId: null });
            yield* notices.retry(first.notice);
            const [next] = yield* notices.pending(sessionId);
            const second = yield* requireStored(yield* notices.start(yield* requireStored(next), now));
            const last = yield* signupPlayer(recorder, communityId, 862_703);
            yield* merge.merge({ communityId, fromPersonId: target.personId, intoPersonId: last.personId, actorPersonId: null });
            yield* notices.receipt(second.notice, null);
            expect(yield* (yield* SeatService).taken(sessionId)).toBe(0);
        })
    );

    it.effect('records a delivery that finishes after the recipient merged', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { player, sessionId, communityId } = yield* weekly(recorder, 8628);
            const target = yield* signupPlayer(recorder, communityId, 862_802);
            const delivery = yield* SignupDeliveryService;
            const finish = yield* holdReply('sendMessage', delivery.enroll(sessionId));
            yield* (yield* PersonMergeService).merge({
                communityId,
                fromPersonId: player.personId,
                intoPersonId: target.personId,
                actorPersonId: null
            });
            yield* finish();
            const [note] = yield* db.select().from(signupNotice).where(eq(signupNotice.sessionId, sessionId));
            expect(note?.messageId).toBe(player.screen().id);
        })
    );

    it.effect('offers a poll vote when a place opens before a full game note is claimed', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { players, sessionId } = yield* weekly(recorder, 8629, 2);
            const other = yield* requireStored(players[1]);
            yield* db.update(session).set({ capacityMax: 1 }).where(eq(session.id, sessionId));
            yield* (yield* SignupNoticeService).catchUp(sessionId, new Date(due));
            yield* db.update(session).set({ capacityMax: 2, status: SessionStatusEnum.OPEN }).where(eq(session.id, sessionId));
            yield* (yield* SignupDeliveryService).deliver(sessionId);
            expect(other.screen().text).toContain('Звільнилося місце. Щоб записатися, натисни «✅ Граю» в опитуванні.');
            expect(yield* (yield* SeatService).taken(sessionId)).toBe(1);
        })
    );
});

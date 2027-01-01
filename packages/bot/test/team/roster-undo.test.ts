import { layer, expect } from '@effect/vitest';
import { SessionStatusEnum, SignupStatusEnum, SignupRoleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { SeatService, SignupService } from '@rondo/core';
import {
    DbService,
    attendance,
    session,
    signup,
    team,
    lineupEntry,
    EntryResolutionEnum,
    lineupDelivery,
    LineupDeliveryStatusEnum
} from '@rondo/db';
import { recordTelegram, interruptSend } from '@rondo/telegram/testing';
import { eq, and } from 'drizzle-orm';

import { teamsCallback } from '../../src/@generic/util/teams-callback.util.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('guarded roster undo', it => {
    it.effect('restores a seat above the limit when nobody moved up', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const { sessionId } = yield* teamsGame('over-limit-undo', { groupChatId: -3928, adminId: 3928, players: 8 });
            yield* db.update(session).set({ capacityMin: 6, capacityMax: 6 }).where(eq(session.id, sessionId));
            const admin = conversation(recorder, 3928);
            yield* testClock.setNow(testClock.kickOff);
            yield* openEditor(admin);
            yield* admin.tap('Bohdan');
            yield* admin.tap('🚫 Не прийшов');
            yield* admin.tap('↩️ Скасувати');
            expect(yield* seats.taken(sessionId)).toBe(8);
        })
    );

    it.effect('offers plain undo after a place opens following a promotion', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('free-undo', { groupChatId: -3929, adminId: 3929, players: 8 });
            yield* db.update(session).set({ capacityMin: 8, capacityMax: 8 }).where(eq(session.id, sessionId));
            const admin = conversation(recorder, 3929);
            yield* testClock.setNow(testClock.kickOff);
            yield* openEditor(admin);
            yield* admin.type('Andriy +1');
            yield* admin.tap('Bohdan');
            yield* admin.tap('🚫 Не прийшов');
            expect(admin.labels().flat()).toContain('↩️ Bohdan у чергу');
            yield* db.update(session).set({ capacityMax: 10 }).where(eq(session.id, sessionId));
            const { row } = yield* draftTeams(sessionId);
            yield* admin.press(teamsCallback.build({ sessionId, version: row.version, page: 0 }, 'e'));
            yield* admin.tap('↩️ Скасувати');
            expect((yield* draftTeams(sessionId)).teams.flat()).toContain('Bohdan');
        })
    );

    it.effect('keeps a guest after an uncertain group send without marking the squad published', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const { sessionId } = yield* teamsGame('uncertain-undo', { groupChatId: -3930, adminId: 3930, players: 9 });
            const admin = conversation(recorder, 3930);
            yield* openEditor(admin);
            yield* admin.tap('Bohdan');
            yield* admin.tap('➕ Bohdan +1');
            const old = admin.screen();
            recorder.failures.set('sendMessage', new Error('socket hang up'));
            yield* admin.tap('✅ Надіслати');
            recorder.failures.delete('sendMessage');
            yield* admin.tapOn(old, '↩️ Скасувати');
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
            expect((yield* seats.roster(sessionId)).find(seat => seat.isGuest)?.status).toBe(SignupStatusEnum.IN);
            expect((yield* draftTeams(sessionId)).row.publishedAt).toBeNull();
        })
    );

    it.effect('protects guest undo during a claimed group send and after interruption', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('interrupted-undo', { groupChatId: -3934, adminId: 3934, players: 9 });
            const admin = conversation(recorder, 3934);
            yield* openEditor(admin);
            yield* admin.tap('Bohdan');
            yield* admin.tap('➕ Bohdan +1');
            const old = admin.screen();
            yield* interruptSend(admin.tap('✅ Надіслати'), 'sendMessage');
            const { row } = yield* draftTeams(sessionId);
            expect(row.publishedAt).toBeNull();
            expect(row.state.history).toHaveLength(0);
            expect(yield* db.select().from(lineupDelivery).where(eq(lineupDelivery.sessionId, sessionId))).toMatchObject([
                { status: LineupDeliveryStatusEnum.UNCERTAIN }
            ]);
            yield* admin.tapOn(old, '↩️ Скасувати');
            expect((yield* draftTeams(sessionId)).teams.flat()).toContain('Bohdan +1');
            yield* admin.tap('Andriy');
            yield* admin.tap('➕ Andriy +1');
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
            const next = yield* draftTeams(sessionId);
            expect(next.row.state.history[0]?.roster?._tag).toBe('guest');
            yield* db
                .update(lineupDelivery)
                .set({ status: LineupDeliveryStatusEnum.CLAIMED })
                .where(eq(lineupDelivery.sessionId, sessionId));
            const base = { sessionId, version: next.row.version, page: 0 };
            yield* admin.press(teamsCallback.build(base, 'e'));
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
            yield* admin.press(teamsCallback.build(base, 'u'));
            expect((yield* draftTeams(sessionId)).teams.flat()).toContain('Andriy +1');
        })
    );

    it.effect('handles an old guest picker and an explicit pair of guests', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('guest-legacy', { groupChatId: -3931, adminId: 3931, players: 22 });
            const admin = conversation(recorder, 3931);
            yield* openEditor(admin);
            const { row, teams } = yield* draftTeams(sessionId);
            const base = { sessionId, version: row.version, page: 0 };
            const index = teams.flat().indexOf('Bohdan');
            yield* admin.press(teamsCallback.build(base, 'G', [index]));
            expect(admin.labels().flat()).toContain('Bohdan');
            yield* admin.press(teamsCallback.build(base, 'P', [index, 2]));
            expect(admin.screen().text).toContain('Bohdan +2');
        })
    );

    it.effect('keeps the queued guest after a withdrawal announced the promotion', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const { admin, vote, sessionId, chatId } = yield* listGame(recorder, 3921, 4);
            for (const [index, name] of ['Adam', 'Ben', 'Chris', 'Dan'].entries()) {
                yield* vote(index, name);
            }
            yield* openEditor(admin);
            yield* admin.tap('Ben');
            yield* admin.tap('➕ Ben +1');
            yield* admin.tap('⏳ Додати в чергу');
            const old = admin.screen();
            yield* vote(0, 'Adam', { optionIds: [] });
            expect(
                recorder.calls.findLast(call => call.method === 'sendMessage' && call.payload.chat_id === chatId)?.payload.text
            ).toContain('Ben +1');
            const before = yield* draftTeams(sessionId);
            yield* admin.tapOn(old, '↩️ Скасувати');
            expect((yield* seats.roster(sessionId)).find(seat => seat.isGuest)?.status).toBe(SignupStatusEnum.IN);
            expect((yield* draftTeams(sessionId)).row).toEqual(before.row);
            expect(admin.screen().text).toContain('Скасувати вже не можна');
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
        })
    );

    it.effect('keeps a published guest and uses the next guest number in the full-game prompt', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const { sessionId } = yield* teamsGame('published-undo', { groupChatId: -3922, adminId: 3922, players: 21 });
            const admin = conversation(recorder, 3922);
            yield* openEditor(admin);
            yield* admin.tap('Bohdan');
            yield* admin.tap('➕ Bohdan +1');
            const old = admin.screen();
            yield* admin.tap('✅ Надіслати');
            const posted = yield* draftTeams(sessionId);
            yield* admin.tapOn(old, '↩️ Скасувати');
            expect((yield* seats.roster(sessionId)).find(seat => seat.isGuest)?.status).toBe(SignupStatusEnum.IN);
            expect((yield* draftTeams(sessionId)).row).toEqual(posted.row);
            expect(admin.screen().text).toContain('Скасувати вже не можна');
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
            yield* admin.tap('Bohdan');
            yield* admin.tap('➕ Bohdan +2');
            expect(admin.screen().text).toContain('Bohdan +2');
        })
    );

    it.effect.each([
        { id: 3923, optionIds: [0], status: SignupStatusEnum.IN },
        { id: 3924, optionIds: [2], status: SignupStatusEnum.OUT },
        { id: 3925, optionIds: [], status: SignupStatusEnum.OUT }
    ])('respects a later ballot $optionIds after a live no-show', ({ id, optionIds, status }) =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const { admin, vote, sessionId } = yield* listGame(recorder, id, 6);
            for (const [index, name] of ['Adam', 'Ben', 'Chris', 'Dan'].entries()) {
                yield* vote(index, name);
            }
            yield* testClock.setNow(testClock.kickOff);
            yield* openEditor(admin);
            yield* admin.tap('Ben');
            yield* admin.tap('🚫 Не прийшов');
            const old = admin.screen();
            expect(old.text).toContain('Ben не прийшов');
            yield* vote(1, 'Ben', { optionIds });
            const before = yield* draftTeams(sessionId);
            yield* admin.tapOn(old, '↩️ Скасувати');
            expect(admin.screen().text).toContain('Скасувати вже не можна');
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
            expect((yield* draftTeams(sessionId)).row).toEqual(before.row);
            expect((yield* seats.roster(sessionId)).find(seat => seat.displayName === 'Ben')?.status).toBe(status);
            expect(yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId))).toHaveLength(
                status === SignupStatusEnum.IN ? 0 : 1
            );
        })
    );

    it.effect('refuses a live undo after the game finishes without touching the lineup', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('finished-undo', { groupChatId: -3926, adminId: 3926, players: 8 });
            const admin = conversation(recorder, 3926);
            yield* testClock.setNow(testClock.kickOff);
            yield* openEditor(admin);
            yield* admin.tap('Bohdan');
            yield* admin.tap('🚫 Не прийшов');
            const before = yield* draftTeams(sessionId);
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* admin.tap('↩️ Скасувати');
            expect(admin.screen().text).toContain('Скасувати вже не можна');
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
            expect((yield* draftTeams(sessionId)).row).toEqual(before.row);
            expect(
                admin
                    .labels()
                    .flat()
                    .some(label => label.startsWith('✅ Надіслати'))
            ).toBe(false);
            expect(yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId))).toHaveLength(1);
        })
    );

    it.effect.each([
        { id: 3927, typed: false },
        { id: 3932, typed: true }
    ])('returns a goalkeeper to a full game without a queue place, typed $typed', ({ id, typed }) =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const signups = yield* SignupService;
            const { sessionId, communityId, people } = yield* teamsGame(`keeper-undo-${id}`, {
                groupChatId: -id,
                adminId: id,
                players: 8,
                keepers: 1
            });
            yield* db.update(session).set({ capacityMax: 7, capacityMin: 7 }).where(eq(session.id, sessionId));
            const keeper = requiredId(people[0]);
            const change = { sessionId, communityId, actorPersonId: null };
            yield* testClock.setNow(testClock.kickOff);
            if (typed) {
                yield* db.delete(signup).where(and(eq(signup.sessionId, sessionId), eq(signup.personId, keeper)));
                yield* db.insert(team).values({ sessionId, ordinal: 1, publishedAt: new Date('2026-11-26T08:00:00Z') });
                yield* db.insert(lineupEntry).values({
                    sessionId,
                    messageId: 1,
                    teamOrdinal: 1,
                    position: 1,
                    personId: keeper,
                    isGk: true,
                    resolvedBy: EntryResolutionEnum.MANUAL
                });
                const { version } = yield* signups.remove(change, { personId: keeper, withGuests: false, isNoShow: true });
                yield* signups.undoRoster(change, { kind: 'no_show', personId: keeper, version });
            } else {
                const admin = conversation(recorder, id);
                yield* openEditor(admin);
                yield* admin.tap('Andriy');
                yield* admin.tap('🚫 Не прийшов');
                yield* admin.tap('↩️ Скасувати');
            }
            expect((yield* seats.roster(sessionId)).find(seat => seat.personId === keeper)).toMatchObject({
                status: SignupStatusEnum.IN,
                role: SignupRoleEnum.GK
            });
            expect(yield* seats.taken(sessionId)).toBe(7);
            yield* signups.toggleNoShow(change, keeper);
            yield* signups.join(change, [keeper]);
            expect(yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId))).toHaveLength(0);
        })
    );
});

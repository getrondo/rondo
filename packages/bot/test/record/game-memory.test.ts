import { randomUUID } from 'node:crypto';

import { expect, layer } from '@effect/vitest';
import { LocaleEnum, MembershipStatusEnum, RecordSourceEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { AliasLinkService, CommunityService, ErasureService, plainText } from '@rondo/core';
import {
    attendance,
    AttendanceOutcomeEnum,
    community,
    DbService,
    EntryResolutionEnum,
    gameEntry,
    gamePost,
    gameRules,
    lineupEntry,
    membership,
    personAlias,
    session,
    team,
    teamMember,
    teamColor,
    telegramAccount
} from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { and, eq, sql } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { memoryEvening } from '../@generic/util/memory-evening.util.ts';

const end = DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 90 * 60_000));
const include = '✅ Надіслати зі спогадом';
const omit = '✅ Без спогаду';
const plain = '✅ Надіслати в «Games»';
const line = 'Рік тому: 🔵 Сині 3:2 🔴 Червоні';
const off = '✅ Згадувати мої ігри';
const quote = `<blockquote>${line}</blockquote>`;
const omitted = '✅ Допис у групі «Games», без спогаду.';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('game memories', it => {
    it.effect('offers the closest final score and keeps the approved line through later edits', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, group, player, sessionId } = yield* memoryEvening(recorder, 831);
            yield* history('2025-11-24', [4, 1]);
            yield* history('2025-11-28');
            yield* history('2025-11-27', null);
            yield* runTeamsTick(end);
            const preview = admin.screen();
            expect(preview.text.endsWith(quote)).toBe(true);
            expect(preview.text).not.toContain('Secret name');
            expect(admin.labels().slice(0, 2)).toEqual([[include], [omit]]);
            yield* admin.tap(include);
            expect(admin.taps()).toBe(1);
            expect(group.post().text.endsWith(`</b></p>${quote}<p>Яка команда найкраща в цій грі?</p>`)).toBe(true);
            expect(plainText(group.post().text)).not.toContain('Додавай');
            const [saved] = yield* db.select({ line: gamePost.memory }).from(gamePost).where(eq(gamePost.sessionId, sessionId));
            expect(saved?.line).toBe(line);
            yield* player.type('/start');
            yield* player.tap(off);
            yield* group.tap(83_100, 'Зелені');
            expect(group.post().text).toContain('Зелені');
            expect(group.post().text.endsWith(quote)).toBe(true);
            expect(group.post().text.split(line)).toHaveLength(2);
            expect(group.post().text).not.toContain('Яка команда');
            yield* admin.tapOn(preview, omit);
            expect(group.posts()).toBe(1);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('sends without a memory in one tap and settles the month', () =>
        recordTelegram(function* ({ recorder }) {
            const { history, admin, group, preview, another } = yield* memoryEvening(recorder, 832);
            yield* history();
            yield* preview();
            const taps = admin.taps();
            yield* admin.tap(omit);
            expect(admin.taps() - taps).toBe(1);
            expect(group.posts()).toBe(1);
            expect(group.post().text).not.toContain('Рік тому');
            expect(admin.screen().text).toBe(omitted);
            expect(group.post().text).toContain('Додавай');
            const next = yield* another('2026-11-26');
            yield* preview(next);
            expect(admin.labels()[0]).toEqual([plain]);
            yield* testClock.setNow(Date.parse('2026-12-01T00:01:00Z'));
            yield* preview(next);
            expect(admin.screen().text).toContain(line);
        })
    );

    it.effect('honours a private opt-out at approval without substituting another game', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, group, preview, player, people, another } = yield* memoryEvening(recorder, 833);
            yield* history();
            const other = yield* history('2025-11-26');
            yield* db
                .update(teamMember)
                .set({ personId: requiredId(people[2]) })
                .where(and(eq(teamMember.sessionId, other), eq(teamMember.personId, requiredId(people[0]))));
            yield* preview();
            const before = admin.screen();
            yield* player.type('/start');
            const taps = player.taps();
            yield* player.tap(off);
            expect(player.taps() - taps).toBe(1);
            expect(recorder.calls.findLast(item => item.method === 'answerCallbackQuery')?.payload.text).toContain('У всіх групах');
            expect(group.posts()).toBe(0);
            yield* admin.tapOn(before, include);
            expect(group.posts()).toBe(1);
            expect(group.post().text).not.toContain('Рік тому');
            expect(admin.screen().text).toBe(omitted);
            const next = yield* another('2026-11-26');
            yield* db.delete(gameEntry).where(eq(gameEntry.sessionId, other));
            yield* preview(next);
            expect(admin.labels()[0]).toEqual([plain]);
            yield* player.type('/start');
            expect(player.screen().text).toContain('Привіт!');
            expect(player.labels().flat()).toContain('⬜ Згадувати мої ігри');
            yield* player.tap('⬜ Згадувати мої ігри');
            expect(recorder.calls.findLast(item => item.method === 'answerCallbackQuery')?.payload.text).toContain('У всіх групах');
            yield* preview(next);
            expect(admin.labels()[0]).toEqual([plain]);
            yield* testClock.setNow(Date.parse('2026-12-01T00:01:00Z'));
            yield* preview(next);
            expect(admin.screen().text).toContain(line);
        })
    );

    it.effect('excludes open identity questions in an import', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const links = yield* AliasLinkService;
            const { history, admin, preview, communityId, people } = yield* memoryEvening(recorder, 834);
            const id = yield* history('2025-11-27', [2, 3], 3);
            yield* db.update(session).set({ source: RecordSourceEnum.IMPORT }).where(eq(session.id, id));
            const [alias] = yield* db.insert(personAlias).values({ communityId, alias: 'A', aliasNorm: 'a' }).returning();
            const row = { sessionId: id, messageId: 55, position: 1, resolvedBy: EntryResolutionEnum.MANUAL };
            const [entry] = yield* db
                .insert(lineupEntry)
                .values([
                    { ...row, teamOrdinal: 1, aliasId: requiredId(alias?.id), resolvedBy: EntryResolutionEnum.ALIAS },
                    { ...row, teamOrdinal: 2, personId: requiredId(people[1]) },
                    { ...row, teamOrdinal: 3, isTeamUndecided: true, personId: requiredId(people[2]) },
                    { ...row, teamOrdinal: 3, position: 2, isGuest: true, resolvedBy: EntryResolutionEnum.GUEST }
                ])
                .returning();
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
            const entryId = requiredId(entry?.id);
            yield* db
                .update(lineupEntry)
                .set({ personId: requiredId(people[3]) })
                .where(eq(lineupEntry.id, entryId));
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
            yield* links.linkEntry({ communityId, entryId, personId: requiredId(people[0]), actorPersonId: null });
            yield* preview();
            expect(admin.screen().text).toContain(line);
        })
    );

    it.effect('allows guests including unresolved guest rows in bot games', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview } = yield* memoryEvening(recorder, 840);
            const id = yield* history();
            yield* db.insert(lineupEntry).values({
                sessionId: id,
                teamOrdinal: 1,
                position: 1,
                messageId: 55,
                resolvedBy: EntryResolutionEnum.GUEST
            });
            yield* preview();
            expect(admin.screen().text).toContain(quote);
            yield* db.update(lineupEntry).set({ isGuest: true }).where(eq(lineupEntry.sessionId, id));
            yield* db.update(session).set({ source: RecordSourceEnum.IMPORT }).where(eq(session.id, id));
            yield* preview();
            expect(admin.screen().text).toContain(quote);
        })
    );

    it.effect('allows a player who left the group', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, people } = yield* memoryEvening(recorder, 841);
            yield* history();
            yield* db
                .update(membership)
                .set({ status: MembershipStatusEnum.LEFT })
                .where(eq(membership.personId, requiredId(people[0])));
            yield* preview();
            expect(admin.screen().text).toContain(quote);
        })
    );

    it.effect('allows a player without a Telegram account', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, people } = yield* memoryEvening(recorder, 842);
            yield* history();
            yield* db.delete(telegramAccount).where(eq(telegramAccount.personId, requiredId(people[0])));
            yield* preview();
            expect(admin.screen().text).toContain(quote);
        })
    );

    it.effect('keeps long colour names and drops the circles before wrapping', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, communityId, group } = yield* memoryEvening(recorder, 843);
            yield* history('2025-11-27', [10, 12]);
            yield* db
                .update(teamColor)
                .set({ emoji: '🟠' })
                .where(and(eq(teamColor.communityId, communityId), eq(teamColor.emoji, '🔵')));
            const long = '<blockquote>Рік тому: Помаранчеві 12:10 Червоні</blockquote>';
            yield* preview();
            expect(admin.screen().text).toContain(long);
            yield* admin.tap(include);
            expect(group.post().text).toContain(long);
        })
    );

    it.effect('excludes erased participants even when only attendance records them', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const erasure = yield* ErasureService;
            const { history, admin, preview, communityId, people } = yield* memoryEvening(recorder, 844);
            const id = yield* history();
            yield* db.insert(attendance).values({ sessionId: id, personId: requiredId(people[4]), outcome: AttendanceOutcomeEnum.LATE });
            yield* erasure.erase({ communityId, personId: requiredId(people[4]) });
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
        })
    );

    it.effect('ignores live goals, unresolved objections and missing team members', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, people } = yield* memoryEvening(recorder, 839);
            const id = yield* history('2025-11-27', null);
            const match = { matchId: randomUUID(), field: 1, teams: [1, 2] };
            const entry = {
                sessionId: id,
                isAdmin: false,
                happenedAt: new Date(testClock.thursdayMorning),
                personId: requiredId(people[0])
            };
            yield* db.insert(gameEntry).values({ ...entry, body: { ...match, kind: 'goal', side: 0 } });
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
            yield* db.insert(gameEntry).values({ ...entry, body: { ...match, kind: 'score', goals: [1, 0] } });
            yield* preview();
            expect(admin.screen().text).toContain('1:0');
            const [dispute] = yield* db
                .insert(gameEntry)
                .values({ ...entry, personId: requiredId(people[1]), body: { ...match, kind: 'score', goals: [2, 0] } })
                .returning();
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
            yield* db.insert(gameEntry).values({ ...entry, body: { kind: 'decline', entryId: requiredId(dispute?.id) } });
            yield* db.delete(teamMember).where(eq(teamMember.sessionId, id));
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
        })
    );

    it.effect('reserves one memory per local calendar month across competing previews', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, another, communityId, group } = yield* memoryEvening(recorder, 835);
            yield* history();
            yield* db.update(community).set({ timezone: 'America/New_York' }).where(eq(community.id, communityId));
            yield* testClock.setNow(Date.parse('2026-12-01T04:59:59Z'));
            yield* preview();
            const first = admin.screen();
            yield* preview(yield* another('2026-11-26'));
            const second = admin.screen();
            yield* admin.tapOn(first, include);
            expect(group.post().text).toContain(line);
            yield* admin.tapOn(second, include);
            expect(group.post().text).not.toContain(line);
            expect(admin.screen().text).toBe(omitted);
            const next = yield* another('2026-11-25');
            yield* preview(next);
            expect(admin.labels()[0]).toEqual([plain]);
            yield* testClock.advanceNow(1000);
            yield* preview(next);
            yield* admin.tap(include);
            expect(group.post().text).toContain(line);
            const slots = yield* db.select({ month: gamePost.memoryMonth }).from(gamePost);
            expect(slots.map(row => row.month)).toEqual(expect.arrayContaining([`${communityId}/2026-11`, `${communityId}/2026-12`]));
        })
    );

    it.effect('clamps a leap day and includes only the seven days on either side', () =>
        recordTelegram(function* ({ recorder }) {
            const { history, admin, preview, another } = yield* memoryEvening(recorder, 836);
            const leap = yield* another('2024-02-29');
            yield* history('2023-03-08');
            yield* history('2023-02-20');
            yield* preview(leap);
            expect(admin.labels()[0]).toEqual([plain]);
            yield* history('2023-02-21');
            yield* preview(leap);
            expect(admin.screen().text).toContain(line);
            yield* history('2023-03-07', [1, 1]);
            yield* preview(leap);
            expect(admin.screen().text).toContain(line);
            yield* history('2023-02-28', [2, 2]);
            yield* preview(leap);
            expect(admin.screen().text).toContain('🔴 Червоні 2:2 🔵 Сині');
        })
    );

    it.effect('shows only a clear leader for several teams and rechecks the group language', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const communities = yield* CommunityService;
            const { history, admin, preview, communityId, people, group } = yield* memoryEvening(recorder, 837);
            const id = yield* history('2025-11-27', [2, 3], 3);
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
            yield* db.insert(gameEntry).values({
                sessionId: id,
                personId: requiredId(people[2]),
                isAdmin: true,
                happenedAt: new Date(testClock.thursdayMorning),
                body: { kind: 'score', matchId: randomUUID(), teams: [2, 3], field: 1, goals: [2, 0] }
            });
            yield* communities.setGroupLocale(communityId, LocaleEnum.DE);
            yield* preview();
            expect(admin.screen().text.endsWith('<blockquote>Vor einem Jahr: 🏆 🔵 Blau</blockquote>')).toBe(true);
            yield* communities.setGroupLocale(communityId, LocaleEnum.EN);
            yield* admin.tap(include);
            expect(group.post().text).not.toContain('A year ago');
            expect(admin.screen().text).toBe(omitted);
        })
    );

    it.effect('counts a board and card finish once with default rules and quotes the leader before the table', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, people, group, sessionId } = yield* memoryEvening(recorder, 845);
            const id = yield* history('2025-11-27', [2, 3], 3);
            yield* db.delete(gameRules).where(eq(gameRules.sessionId, id));
            const score = (time: string, teams: readonly number[], goals: readonly number[]) => ({
                sessionId: id,
                personId: requiredId(people[0]),
                isAdmin: true,
                happenedAt: DateTime.toDate(DateTime.makeUnsafe(`2025-11-27T${time}:00Z`)),
                body: { kind: 'score', matchId: randomUUID(), field: 1, teams, goals }
            });
            const card = score('19:01', [1, 2], [2, 3]);
            yield* db
                .insert(gameEntry)
                .values([
                    { ...card, body: { ...card.body, card: true } },
                    score('19:10', [3, 2], [2, 0]),
                    { ...score('19:20', [2, 1], [1, 0]), sessionId }
                ]);
            yield* preview();
            const leader = '<blockquote>Рік тому: 🏆 🟢 Зелені</blockquote>';
            expect(admin.screen().text).toContain(leader);
            yield* admin.tap(include);
            expect(group.post().text).toContain(`</p>${leader}<table>`);
        })
    );

    it.effect('excludes a late scorer recorded only in goal totals after an opt-out', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, people } = yield* memoryEvening(recorder, 846);
            const id = yield* history();
            const playerId = requiredId(people[3]);
            yield* db.insert(gameEntry).values({
                sessionId: id,
                personId: playerId,
                isAdmin: false,
                happenedAt: new Date(testClock.thursdayMorning),
                body: { kind: 'total', playerId, goals: 1 }
            });
            yield* preview();
            expect(admin.screen().text).toContain(quote);
            const late = conversation(recorder, 84_603);
            yield* late.type('/start');
            yield* late.tap(off);
            yield* preview();
            expect(admin.labels()[0]).toEqual([plain]);
        })
    );

    it.effect('releases the month on refusal and drops the line on retry after an opt-out', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview, another, group, player, sessionId, communityId } = yield* memoryEvening(recorder, 838);
            yield* history();
            yield* preview();
            recorder.failures.set('sendRichMessage', refusal('sendRichMessage', 'Bad Request'));
            yield* admin.tap(include);
            recorder.failures.delete('sendRichMessage');
            yield* preview();
            expect(admin.screen().text).toContain(line);
            recorder.failures.set('sendRichMessage', new Error('socket closed'));
            yield* admin.tap(include);
            recorder.failures.delete('sendRichMessage');
            expect(admin.screen().text).toContain('Не знаю, чи дійшов допис');
            yield* player.type('/start');
            yield* player.tap(off);
            yield* admin.tap('Нема, надіслати ще раз');
            expect(group.posts()).toBe(1);
            expect(group.post().text).not.toContain(quote);
            expect(admin.screen().text).toBe(omitted);
            const [saved] = yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId));
            expect(saved).toMatchObject({ memory: null, memoryMonth: `${communityId}/2026-11` });
            yield* preview(yield* another('2026-11-26'));
            expect(admin.labels()[0]).toEqual([plain]);
        })
    );

    it.effect('honours an old preview without a memory when replacing a deleted message', () =>
        recordTelegram(function* ({ recorder }) {
            const { history, admin, preview, group } = yield* memoryEvening(recorder, 847);
            yield* history();
            yield* preview();
            const old = admin.screen();
            yield* admin.tap(include);
            expect(group.post().text).toContain(quote);
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
            yield* group.tap(84_700, 'Сині');
            recorder.failures.delete('editMessageText');
            yield* admin.tapOn(old, omit);
            expect(group.posts()).toBe(2);
            expect(group.post().text).not.toContain(quote);
            expect(admin.screen().text).toBe(omitted);
            yield* group.tap(84_700, 'Зелені');
            expect(group.post().text).not.toContain(quote);
        })
    );

    it.effect('replaces a November post in December without spending the new month', () =>
        recordTelegram(function* ({ recorder }) {
            const { history, admin, preview, another, group } = yield* memoryEvening(recorder, 848);
            yield* history();
            yield* preview();
            yield* admin.tap(include);
            expect(group.post().text).toContain(quote);
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
            yield* group.tap(84_800, 'Сині');
            recorder.failures.delete('editMessageText');
            yield* testClock.setNow(Date.parse('2026-12-01T00:01:00Z'));
            yield* preview();
            yield* admin.tap(plain);
            expect(group.posts()).toBe(2);
            expect(group.post().text).not.toContain(quote);
            expect(admin.screen().text).toBe(omitted);
            yield* preview(yield* another('2026-11-26'));
            expect(admin.screen().text).toContain(quote);
        })
    );

    it.effect('offers a ranked winner without score entries', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview } = yield* memoryEvening(recorder, 850);
            const id = yield* history('2025-11-27', null, 3);
            const winner = and(eq(team.sessionId, id), eq(team.ordinal, 2));
            yield* db.update(team).set({ rank: 1 }).where(winner);
            yield* preview();
            expect(admin.screen().text).toContain('Рік тому: 🏆 🔵 Сині');
        })
    );

    it.effect('keeps scheduled and manual offers available when history cannot be read', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { history, admin, preview } = yield* memoryEvening(recorder, 849);
            yield* history();
            yield* db.execute(sql`alter table play.game_entry rename to unavailable`);
            yield* Effect.gen(function* () {
                yield* runTeamsTick(end);
                expect(admin.labels()[0]).toEqual([plain]);
                yield* admin.type('/start');
                yield* preview();
                expect(admin.labels()[0]).toEqual([plain]);
            }).pipe(Effect.ensuring(db.execute(sql`alter table play.unavailable rename to game_entry`).pipe(Effect.orDie)));
            yield* preview();
            expect(admin.screen().text).toContain(quote);
        })
    );
});

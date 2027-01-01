import { layer, expect } from '@effect/vitest';
import { type ActionSchema, LocaleEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { ActionSummaryService, ProposalService, SessionService } from '@rondo/core';
import { DbService, membership, person, telegramAccount, session, venue, signup } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { eq, and } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { toShortId } from '../../src/@generic/util/to-short-id.util.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';

const member = { id: 9901, is_bot: false as const, first_name: 'Member', language_code: 'ru' };

const groupMessage = (
    chatId: number,
    from: { readonly id: number; readonly first_name: string; readonly username?: string },
    extra: object
) =>
    deliver({
        message: {
            message_id: 1,
            date: 0,
            chat: { id: chatId, type: 'supergroup', title: 'Games' },
            from: { is_bot: false, ...from },
            ...extra
        }
    });

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const lastAnswer = () => recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text;

    return { recorder, lastAnswer };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('members and security', it => {
    it.effect('follows a member who writes, leaves, rejoins, renames and changes the username', () =>
        record(function* () {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('members-life', { groupChatId: -8001, adminId: 1001 });
            const user = { id: 9801, first_name: 'Anna', username: 'anna_old' };
            yield* groupMessage(-8001, user, { text: 'hello' });
            const statusOf = Effect.fn('test.statusOf')(function* () {
                const [row] = yield* db
                    .select({ status: membership.status, name: person.displayName, username: telegramAccount.username })
                    .from(membership)
                    .innerJoin(telegramAccount, eq(telegramAccount.personId, membership.personId))
                    .innerJoin(person, eq(person.id, membership.personId))
                    .where(and(eq(membership.communityId, communityId), eq(telegramAccount.tgUserId, 9801n)));

                return row;
            });
            const wrote = yield* statusOf();
            yield* groupMessage(-8001, { id: 1001, first_name: 'Admin' }, { left_chat_member: { ...user, is_bot: false } });
            const left = yield* statusOf();
            yield* groupMessage(-8001, { id: 1001, first_name: 'Admin' }, { new_chat_members: [{ ...user, is_bot: false }] });
            const back = yield* statusOf();
            yield* groupMessage(-8001, { id: 9801, first_name: 'Anna B', username: 'anna_new' }, { text: 'renamed' });
            const renamed = yield* statusOf();

            expect(wrote).toEqual({ status: 'active', name: 'Anna', username: 'anna_old' });
            expect(left?.status).toBe('left');
            expect(back?.status).toBe('active');
            expect(renamed).toEqual({ status: 'active', name: 'Anna B', username: 'anna_new' });
        })
    );

    it.effect('rejects, expires and refuses a foreign confirmation button', () =>
        record(function* ({ recorder }) {
            const actionSummaryService = yield* ActionSummaryService;
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('assistant-buttons', { groupChatId: -8002, adminId: 1002 });
            const admin = conversation(recorder, adminNumbered(1002));
            const stranger = conversation(recorder, member);
            const propose = (localDate: string) =>
                Effect.gen(function* () {
                    const action: typeof ActionSchema.Type = {
                        _tag: 'create_session',
                        localDate,
                        localTime: '10:00',
                        venueId: null,
                        capacityMax: 10,
                        title: null,
                        announce: false
                    };
                    const summary = yield* actionSummaryService.describe(action, LocaleEnum.UK, communityId);

                    return yield* proposalService.propose({ communityId, tgUserId: 1002n, action, summary });
                });
            const rejected = yield* propose('2026-12-12');
            yield* admin.press(`act:${rejected}:n`);
            const foreign = yield* propose('2026-12-13');
            yield* stranger.press(`act:${foreign}:y`);
            const expiring = yield* propose('2026-12-14');
            yield* testClock.advanceNow(31 * 60_000);
            yield* admin.press(`act:${expiring}:y`);
            const expiredText = recorder.calls.findLast(call => call.method === 'editMessageText')?.payload.text;
            const games = yield* db.select().from(session).where(eq(session.communityId, communityId));

            expect(
                String(
                    recorder.calls.findLast(call => call.method === 'editMessageText' && String(call.payload.text).includes('Скасовано'))
                        ?.payload.text
                )
            ).toContain('нічого не змінено');
            expect(String(expiredText)).toContain('Час на підтвердження минув');
            expect(games.filter(game => ['2026-12-12', '2026-12-13', '2026-12-14'].includes(game.localDate))).toHaveLength(0);
        })
    );

    it.effect('answers members without the menu and refuses a game of another community in callback data', () =>
        record(function* ({ recorder, lastAnswer }) {
            const sessionService = yield* SessionService;

            const { communityId: other } = yield* seasonFixture.seedSeason('security-other', { groupChatId: -8004, adminId: 1004 });
            yield* seasonFixture.seedSeason('security-own', { groupChatId: -8003, adminId: 1003 });
            const foreignGame = yield* sessionService.create({
                communityId: other,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-01',
                localTime: '19:00',
                venueId: null,
                capacityMax: 10,
                title: null,
                actorPersonId: null
            });
            const stranger = conversation(recorder, member);
            const admin = conversation(recorder, adminNumbered(1003));
            yield* stranger.type('/newgame');
            const refusedCommand = stranger.screen().text;
            yield* stranger.press('m:gl');
            const refusedTap = lastAnswer();
            yield* admin.type('/menu');
            yield* admin.press(`m:g:${toShortId(foreignGame)}`);
            const foreignCard = lastAnswer();
            yield* admin.press(`c:p:${toShortId(foreignGame)}`);
            const foreignAction = lastAnswer();

            expect(refusedCommand).toContain('Пока я работаю с администраторами');
            expect(String(refusedTap)).toContain('больше не администратор');
            expect(String(foreignCard)).toContain('Цієї гри вже немає');
            expect(String(foreignAction)).toContain('Цієї гри вже немає');
            expect(admin.screen().text).toContain('Rondo');
        })
    );

    it.effect('escapes names and places in every text posted to the group', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId, north } = yield* seasonFixture.seedSeason('security-html', { groupChatId: -8005, adminId: 1005 });
            yield* db
                .update(venue)
                .set({ name: 'R&D <Arena>', address: 'Gate "A" & <B>', lat: 48.1, lng: 16.1 })
                .where(eq(venue.id, north));
            const admin = conversation(recorder, adminNumbered(1005));
            yield* admin.type('/newgame');
            yield* admin.tap('Макс. 22');
            yield* admin.type('1');
            yield* admin.tap('✅ Надіслати');
            const pollId = recorded.lastPollId(recorder, -8005);
            const vote = (id: number, name: string, optionIds: number[]) =>
                deliver({
                    poll_answer: {
                        poll_id: pollId,
                        user: { id, is_bot: false, first_name: name },
                        option_ids: optionIds,
                        option_persistent_ids: []
                    }
                });
            yield* vote(9951, '<b>Bob</b>', [0]);
            yield* vote(9952, 'Eve & Co', [0]);
            yield* vote(9953, 'Third', [0]);
            yield* vote(9954, 'Fourth', [0]);
            yield* vote(9951, '<b>Bob</b>', []);
            yield* vote(9951, '<b>Bob</b>', [0]);
            const [game] = yield* db
                .select()
                .from(session)
                .where(and(eq(session.communityId, communityId), eq(session.localDate, '2026-11-27')));
            yield* db
                .update(signup)
                .set({ status: SignupStatusEnum.IN })
                .where(eq(signup.sessionId, requiredId(game?.id)));
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            yield* admin.tap('🕖 Час');
            yield* admin.tap('19:30');
            yield* admin.tap('✅ Змінити й написати в «Games»');
            yield* admin.tap('👕 Склади');
            yield* admin.tap('✅ Надіслати в «Games»');
            const posts = recorder.calls
                .filter(call => call.method === 'sendMessage' && call.payload.chat_id === -8005)
                .map(call => String(call.payload.text));
            const texts = [String(recorded.pollsTo(recorder, -8005).at(-1)?.payload.description), ...posts];

            expect(texts.length).toBeGreaterThanOrEqual(4);
            expect(texts.every(text => !text.includes('<Arena>') && !text.includes('<b>Bob</b>') && !text.includes('Eve & Co'))).toBe(true);
            expect(texts.join('\n')).toContain('R&amp;D &lt;Arena&gt;');
            expect(texts.join('\n')).toContain('Eve &amp; Co');
        })
    );
});

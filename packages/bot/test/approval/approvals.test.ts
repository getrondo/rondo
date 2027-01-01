import { layer, expect } from '@effect/vitest';
import { ChatPurposeEnum, LocaleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { ProposalService, ActionSummaryService, plainText } from '@rondo/core';
import { linkGroup } from '@rondo/core/testing';
import { DbService, pendingAction, community, session, signup, telegramChat } from '@rondo/db';
import { recordingTest, makeRecorder, refusal } from '@rondo/telegram/testing';
import { sql, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { openOverview } from '../@generic/util/open-overview.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const proposed = Effect.fn('test.proposed')(function* (helper: ReturnType<typeof conversation>) {
    yield* helper.type('/newgame');
    yield* helper.tap('✅ Send to “Games”');
});

const record = recordingTest(() => {
    const blocked = new Set<unknown>();
    const recorder = makeRecorder((method, payload, fallback) => {
        if (method === 'sendMessage' && blocked.has(payload.chat_id)) {
            throw refusal(method, 'Forbidden: bot was kicked', { error_code: 403 });
        }

        return fallback();
    });
    const sentTo = (chatId: number) => recorder.calls.filter(call => call.payload.chat_id === chatId);
    const writesTo = (chatId: number) => sentTo(chatId).map(call => call.method);
    // The approver has the group, the helper is another admin
    const twoAdmins = Effect.fn('test.twoAdmins')(function* (slug: string, approverId: number, chatId: number) {
        const seeded = yield* seasonFixture.seedSeason(slug, { groupChatId: chatId, adminId: approverId });
        yield* seasonFixture.grantOrganizer(seeded.communityId, approverId + 1);

        return {
            ...seeded,
            approver: conversation(recorder, approverId),
            helper: conversation(recorder, approverId + 1, 'en')
        };
    });

    return { recorder, blocked, sentTo, writesTo, twoAdmins };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('a post of another admin', it => {
    it.effect('closes an unheard request when a poll lookup fails and lets the requester ask again', () =>
        record(function* ({ twoAdmins, sentTo }) {
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const { communityId, approver, helper } = yield* twoAdmins('approval-read-failure', 4297, -42_097);
            yield* approver.type('/newgame');
            yield* approver.tap('✅ Надіслати');
            yield* linkGroup(communityId, { chatId: -42_098, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const action = { _tag: 'forward_poll', sessionId: requiredId(game?.id), chatId: '-42098' } as const;
            const propose = proposalService.propose({ communityId, tgUserId: 4298n, action, summary: 'forward' });
            const actionId = yield* propose;
            yield* helper.type('/menu');
            const before = sentTo(4297).length;
            const owners = sentTo(42).length;
            const logs: unknown[] = [];
            const collect = Logger.make(({ message }) => logs.push(message));
            yield* db.execute(sql`alter table comms.telegram_poll rename to unavailable`);
            yield* helper
                .press(`act:${actionId}:y`)
                .pipe(
                    Effect.provideService(Logger.CurrentLoggers, new Set([collect])),
                    Effect.ensuring(db.execute(sql`alter table comms.unavailable rename to telegram_poll`).pipe(Effect.orDie))
                );
            const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

            expect(row).toMatchObject({ approverTgUserId: 4297n, status: 'failed', result: { failure: { code: 'unexpected' } } });
            expect(logs.flat()).toContain('EffectDrizzleQueryError SqlSyntaxError 42P01');
            expect(sentTo(42)).toHaveLength(owners);
            expect(sentTo(4297)).toHaveLength(before);
            expect(helper.screen().text).toContain('Something went wrong. Nothing sent. Try again.');
            yield* helper.press(`act:${yield* propose}:y`);
            expect(recorded.labelsOf(approver.screen())).toContain('✅ Надіслати в «Second»');
            expect(sentTo(-42_098)).toEqual([]);
        })
    );

    it.effect('reaches the group only after the approver saw exactly it and tapped ✅, and the other admin hears the outcome', () =>
        record(function* ({ twoAdmins, sentTo, recorder, writesTo }) {
            const { approver, helper, communityId } = yield* twoAdmins('approve-yes', 4201, -42_001);
            yield* proposed(helper);
            const waiting = helper.screen();
            const request = approver.screen();
            const before = sentTo(-42_001).length;
            yield* approver.tap('✅ Надіслати в «Games»');
            const [poll] = recorded.pollsTo(recorder, -42_001);
            yield* approver.tapOn(request, '✅ Надіслати в «Games»');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(waiting.text).toBe('⏳ Waiting for Admin 4201. Nothing sent to the group yet.');
            expect(before).toBe(0);
            expect(request.text).toContain('🙋 <b>Admin 4202</b> хоче написати в «Games»:');
            expect(request.text).toContain('Без твого ✅ у групу нічого не піде.');
            expect(request.text).toContain('список гравців під опитуванням');
            const shown = plainText(request.text.split('<blockquote>')[1]?.split('</blockquote>')[0] ?? '');
            expect(approver.screen().text).toBe(`${shown}\n\nВиконано ✅`);
            expect(recorded.labelsOf(request)).toEqual(['✅ Надіслати в «Games»', '✏️ Змінити', '✖️ Не надсилати']);
            expect(request.text).toContain(String(poll?.payload.question).split('\n')[0]);
            expect(recorded.pollsTo(recorder, -42_001)).toHaveLength(1);
            expect(writesTo(-42_001)).toEqual(['sendPoll', 'sendRichMessage', 'pinChatMessage']);
            expect(game?.status).toBe('open');
            expect(helper.screen().text).toContain('✅ Approved and sent.');
        })
    );

    it.effect('tells the approver about withdrawal in their language', () =>
        record(function* ({ twoAdmins }) {
            const { approver, helper } = yield* twoAdmins('approval-withdraw-language', 4255, -42_055);
            yield* proposed(helper);
            const title = approver.screen().text.split('<blockquote>')[1]?.split('\n')[0];
            expect(title).toContain('Нова гра');
            yield* helper.tap('Withdraw request');
            expect(approver.screen().text).toBe(`${title}\n\n↩️ Запит відкликано. У групу нічого не надіслано.`);
            expect(helper.screen().text).toBe('Cancelled. Nothing changed.');
        })
    );
    it.effect('stays out of the group after ✖️, and the other admin cannot approve it', () =>
        record(function* ({ twoAdmins, sentTo }) {
            const { approver, helper, communityId } = yield* twoAdmins('approve-no', 4211, -42_011);
            yield* proposed(helper);
            const request = approver.screen();
            const data = request.buttons[0]?.[0]?.callback_data ?? '';
            yield* helper.press(data);
            const own = sentTo(-42_011).length;
            yield* approver.tap('✖️ Не надсилати');
            yield* approver.tapOn(request, '✅ Надіслати в «Games»');

            expect(own).toBe(0);
            expect(sentTo(-42_011)).toEqual([]);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toEqual([]);
            expect(helper.screen().text).toContain('✖️ Declined. Nothing sent to the group.');
        })
    );

    it.effect('opens for a change by the approver, who then posts it as their own', () =>
        record(function* ({ twoAdmins, recorder }) {
            const { approver, helper } = yield* twoAdmins('approve-edit', 4221, -42_021);
            yield* proposed(helper);
            yield* approver.tap('✏️ Змінити');
            const draft = approver.screen();
            yield* approver.type('14');
            yield* approver.tap('✅ Надіслати в «Games»');
            const [poll] = recorded.pollsTo(recorder, -42_021);

            expect(draft.text).toContain('Опитування буде таким:');
            expect(helper.screen().text).toContain('✏️ The organiser will edit this. Nothing sent to the group.');
            expect(String(poll?.payload.question)).toContain('14 місць');
            expect(recorded.pollsTo(recorder, -42_021)).toHaveLength(1);
        })
    );

    it.effect('must be approved again after a change, and runs out at the kick-off', () =>
        record(function* ({ twoAdmins, writesTo }) {
            const db = yield* DbService;
            const { approver, helper, communityId } = yield* twoAdmins('approve-again', 4231, -42_031);
            yield* proposed(helper);
            const first = approver.screen();
            yield* db
                .update(community)
                .set({ settings: { ingest: {}, poll: { question: 'Інший текст {date}', answers: ['+', '-'] } } })
                .where(eq(community.id, communityId));
            yield* approver.tap('✅ Надіслати в «Games»');
            const changed = approver.seen().find(message => message.id === first.id);
            yield* proposed(helper);
            const second = approver.screen();
            yield* testClock.advanceNow(40 * 60 * 60_000);
            yield* approver.tapOn(second, '✅ Надіслати в «Games»');

            expect(changed?.text).toContain('Дані змінилися, нічого не надіслано.');
            expect(approver.seen().find(message => message.id === second.id)?.text).toBe('Час на підтвердження минув.');
            expect(writesTo(-42_031)).toEqual([]);
        })
    );

    it.effect('covers changes, forwards and quiet cancellations too', () =>
        record(function* ({ twoAdmins, sentTo, recorder, writesTo }) {
            const { approver, helper, communityId } = yield* twoAdmins('approve-all', 4241, -42_041);
            yield* approver.type('/newgame');
            yield* approver.tap('✅ Надіслати');
            yield* linkGroup(communityId, { chatId: -42_042, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            const start = sentTo(-42_041).length;
            const openCard = (time: string) => helper.type('/games').pipe(Effect.andThen(helper.tap(`Fri 27 Nov ${time}`)));
            yield* openCard('19:00');
            yield* helper.tap('🕖 Time');
            yield* helper.tap('19:30');
            yield* helper.tap('✅ Change and send to “Games”');
            const change = approver.screen();
            const untouched = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            yield* approver.tap('✅ Надіслати в «Games»');
            const notice = sentTo(-42_041).findLast(call => call.method === 'sendMessage');
            yield* openCard('19:30');
            yield* helper.tap('📣 Also send to “Second”');
            yield* helper.tap('✅ Send to “Second”');
            const previewed = recorded.forwardsTo(recorder, 4241).length;
            const early = writesTo(-42_042);
            yield* approver.tap('✅ Надіслати в «Second»');
            yield* openCard('19:30');
            yield* helper.tap('✖️ Cancel game');
            yield* helper.tap('Weather');
            yield* helper.tap('Cancel without notifying');
            const quiet = approver.screen();
            const beforeClose = writesTo(-42_041).filter(method => method === 'stopPoll');
            yield* approver.tap('✅ Так');
            const games = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(start).toBe(3);
            expect(change.text).toContain('19:00 → 19:30');
            expect(untouched.map(game => game.startsAt.toISOString())).toEqual(['2026-11-27T18:00:00.000Z']);
            expect(notice?.method).toBe('sendMessage');
            expect(change.text).toContain('🕐 Час: 19:00 → 19:30');
            expect(previewed).toBe(1);
            expect(early).toEqual([]);
            expect(writesTo(-42_042)).toContain('forwardMessage');
            expect(quiet.text).toContain('хоче написати в «Games»');
            expect(beforeClose).toEqual([]);
            expect(writesTo(-42_041)).toContain('stopPoll');
            expect(games.map(game => game.status)).toEqual(['cancelled']);
        })
    );

    it.effect('sends the squads of another admin to the approver first', () =>
        record(function* ({ recorder, sentTo }) {
            const { communityId, sessionId } = yield* teamsGame('approve-teams', { groupChatId: -42_051, adminId: 4251, players: 10 });
            yield* seasonFixture.grantOrganizer(communityId, 4252);
            const approver = conversation(recorder, 4251);
            const helper = conversation(recorder, 4252);
            yield* openOverview(helper);
            const preview = helper.screen().text.split('\n').slice(0, 4).join('\n');
            yield* helper.press(buttonData(helper.screen(), '✅ Надіслати в «Games»'));
            const waiting = helper.screen().text;
            const request = approver.screen();
            const early = sentTo(-42_051).length;
            yield* approver.tap('✅ Надіслати в «Games»');
            const posted = String(sentTo(-42_051).at(-1)?.payload.text);

            expect(sessionId).not.toBe('');
            expect(waiting).toContain('⏳ Чекаємо на Admin 4251. У групу ще нічого не надіслано.');
            expect(early).toBe(0);
            expect(request.text).toContain('👥 Опублікувати склади');
            expect(posted.split('\n').slice(0, 4).join('\n')).toBe(preview);
        })
    );

    it.effect('posts nothing and tells the owner when nobody can approve or the approver never opened the bot', () =>
        record(function* ({ twoAdmins, recorder, sentTo }) {
            const db = yield* DbService;
            const { helper, communityId } = yield* twoAdmins('approve-unheard', 4261, -42_061);
            yield* helper.type('/newgame');
            const form = helper.screen();
            recorder.failures.set(
                'sendMessage',
                refusal('sendMessage', 'Forbidden: bot can not initiate conversation', { error_code: 403 })
            );
            yield* helper.tapOn(form, '✅ Send to “Games”');
            recorder.failures.delete('sendMessage');
            const unheard = helper.screen().text;
            yield* db.update(community).set({ approverTgUserId: null }).where(eq(community.id, communityId));
            yield* proposed(helper);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));

            expect(unheard).toContain('The organiser hasn’t opened the bot yet. Nothing sent to the group.');
            expect(helper.screen().text).toContain('Nobody is available to approve this. Nothing sent to the group.');
            expect(sentTo(42).some(call => String(call.payload.text).includes('Організатор недоступний'))).toBe(true);
            expect(rows.map(row => row.status)).toEqual(['failed', 'failed']);
            expect(sentTo(-42_061)).toEqual([]);
        })
    );
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('what a request and its result say', it => {
    it.effect('previews a forward with the poll itself and sends nothing when it cannot be shown', () =>
        record(function* ({ twoAdmins, recorder }) {
            const { approver, communityId } = yield* twoAdmins('say-forward', 4401, -44_001);
            yield* approver.type('/newgame');
            const form = approver.screen().text;
            yield* approver.tap('✅ Надіслати');
            yield* linkGroup(communityId, { chatId: -44_002, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            yield* approver.type('/games');
            yield* approver.tap('Пт 27.11 19:00');
            const card = approver.screen();
            recorder.failures.set('forwardMessage', refusal('forwardMessage', 'Bad Request: message to forward not found'));
            yield* approver.tap('📣 Надіслати ще в «Second»');
            recorder.failures.delete('forwardMessage');
            const hidden = approver.screen();
            yield* approver.tapOn(card, '📣 Надіслати ще в «Second»');
            const shown = approver.screen().text;
            const [preview] = recorded.forwardsTo(recorder, 4401).slice(-1);
            yield* approver.tap('✅ Надіслати в «Second»');
            const [sent] = recorded.forwardsTo(recorder, -44_002);

            expect(recorded.labelsOf(hidden).some(label => label.startsWith('✅'))).toBe(false);
            expect(shown).toContain('Надішлю саме це опитування 👇');
            expect(form).toContain('📌 Закріплю, під ним список гравців');
            expect(shown).toContain('📌 Закріплю його, а після гри закрию.');
            expect(preview?.payload.message_id).toBe(sent?.payload.message_id);
            expect(recorded.forwardsTo(recorder, -44_002)).toHaveLength(1);
        })
    );

    it.effect('tells the other admin once, within the hour, that the time for an approval ran out', () =>
        record(function* ({ twoAdmins, sentTo }) {
            const { helper } = yield* twoAdmins('say-expired', 4411, -44_011);
            yield* proposed(helper);
            yield* testClock.advanceNow(40 * 60 * 60_000);
            yield* runTeamsTick(new Date(testClock.thursdayMorning + 40 * 60 * 60_000));
            const told = helper.screen().text;
            const count = helper.seen().length;
            yield* runTeamsTick(new Date(testClock.thursdayMorning + 41 * 60 * 60_000));

            expect(told).toContain('⌛ Approval expired. Nothing sent to the group.');
            expect(helper.seen()).toHaveLength(count);
            expect(sentTo(-44_011)).toEqual([]);
        })
    );

    it.effect('names the group whose poll stays open, what was sent and what was not', () =>
        record(function* ({ twoAdmins, blocked, writesTo }) {
            const { approver, communityId } = yield* twoAdmins('say-result', 4421, -44_021);
            yield* linkGroup(communityId, { chatId: -44_021, title: '<i>Games</i>' });
            yield* approver.type('/newgame');
            yield* approver.tap('✅ Надіслати');
            yield* linkGroup(communityId, { chatId: -44_022, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            const card = (time: string) => approver.type('/games').pipe(Effect.andThen(approver.tap(`Пт 27.11 ${time}`)));
            yield* card('19:00');
            yield* approver.tap('📣 Надіслати ще в «Second»');
            yield* approver.tap('✅ Надіслати в «Second»');
            yield* card('19:00');
            yield* approver.tap('🕖 Час');
            yield* approver.tap('19:30');
            blocked.add(-44_022);
            yield* approver.tap('✅ Змінити й написати');
            blocked.clear();
            const partial = approver.screen().text;
            yield* linkGroup(communityId, { chatId: -44_022, title: 'Second', purpose: ChatPurposeEnum.OTHER, isPosting: false });
            yield* card('19:30');
            yield* approver.tap('✖️ Скасувати гру');
            yield* approver.tap('Погода');
            yield* approver.tap('Скасувати гру без повідомлення');

            expect(partial).toContain('Надіслано: «&lt;i&gt;Games&lt;/i&gt;». Не дійшло або невідомо: «Second».');
            expect(approver.screen().text).toContain('Опитування ще відкрите в «&lt;i&gt;Games&lt;/i&gt;», «Second»');
            expect(writesTo(-44_021)).not.toContain('stopPoll');
        })
    );

    it.effect('shows the approver a notice as it is now when its mentions changed, and sends only that one', () =>
        record(function* ({ twoAdmins, recorder, sentTo }) {
            const { approver, helper } = yield* twoAdmins('say-fresh', 4441, -44_041);
            yield* approver.type('/newgame');
            yield* approver.tap('✅ Надіслати');
            yield* helper.type('/games');
            yield* helper.tap('Fri 27 Nov 19:00');
            yield* helper.tap('🕖 Time');
            yield* helper.tap('19:30');
            yield* helper.tap('✅ Change and send to “Games”');
            const old = approver.screen();
            yield* deliver({
                poll_answer: {
                    poll_id: recorded.lastPollId(recorder, -44_041),
                    user: { id: 44_411, is_bot: false, first_name: 'Newcomer' },
                    option_ids: [0],
                    option_persistent_ids: []
                }
            });
            yield* approver.tapOn(old, '✅ Надіслати в «Games»');
            const early = sentTo(-44_041).filter(call => call.method === 'sendMessage');
            const fresh = approver.seen().at(-1) ?? old;
            yield* approver.tapOn(fresh, '✅ Надіслати в «Games»');
            const posted = sentTo(-44_041).filter(call => call.method === 'sendMessage');

            expect(early).toEqual([]);
            expect(approver.seen().find(message => message.id === old.id)?.text).toContain('🔄 Дані змінилися, нічого не надіслано.');
            expect(fresh.text).toContain('Newcomer');
            const approved = approver.seen().find(message => message.id === fresh.id)?.text ?? '';
            const shown = plainText(fresh.text.split('<blockquote>')[1]?.split('</blockquote>')[0] ?? '');
            expect(approved).toBe(`${shown}\n\nВиконано ✅`);
            expect(helper.screen().text).toContain('✏️ Edit game: Fri 27 Nov 19:00 · North Arena → Fri 27 Nov 19:30');
            expect(posted.map(call => String(call.payload.text).includes('Newcomer'))).toEqual([true]);
            expect(helper.screen().text).toContain('✅ Approved and sent.');
        })
    );

    it.effect('rebuilds the request without splicing in a stored summary', () =>
        record(function* ({ twoAdmins, sentTo }) {
            const proposalService = yield* ProposalService;

            const { helper, approver, communityId } = yield* twoAdmins('say-long', 4431, -44_031);
            const action = {
                _tag: 'create_session' as const,
                localDate: '2026-12-11',
                localTime: '19:00',
                venueId: null,
                capacityMax: null,
                title: null,
                announce: true,
                chatId: '-44031'
            };
            const actionId = yield* proposalService.propose({
                communityId,
                tgUserId: 4432n,
                action,
                summary: `Гра\n\n${'<'.repeat(5000)}`
            });
            yield* helper.type('/menu');
            yield* helper.press(`act:${actionId}:y`);
            const sent = String(sentTo(4431).at(-1)?.payload.text);

            expect(approver.screen().buttons.length).toBeGreaterThan(0);
            expect(sent).not.toContain('&lt;'.repeat(10));
            expect(sent.replaceAll('&lt;', '<').length).toBeLessThan(4096);
        })
    );
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('switches of a group', it => {
    it.effect('mentions a promoted player in the group only after that switch was turned on', () =>
        record(function* ({ twoAdmins, recorder, writesTo, sentTo }) {
            const db = yield* DbService;
            const { approver, communityId } = yield* twoAdmins('switch-mention', 4301, -43_001);
            yield* linkGroup(communityId, { chatId: -43_001, title: 'Games', isMentioning: false });
            yield* approver.type('/newgame');
            yield* approver.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            yield* db
                .update(session)
                .set({ capacityMin: 1, capacityMax: 1 })
                .where(eq(session.id, requiredId(game?.id)));
            const vote = (id: number, optionIds: number[]) =>
                deliver({
                    poll_answer: {
                        poll_id: recorded.lastPollId(recorder, -43_001),
                        user: { id, is_bot: false, first_name: `V${id}` },
                        option_ids: optionIds,
                        option_persistent_ids: []
                    }
                });
            yield* testClock.advanceNow(3000);
            yield* vote(43_011, [0]);
            yield* testClock.advanceNow(3000);
            yield* vote(43_012, [0]);
            yield* testClock.advanceNow(3000);
            yield* vote(43_011, [1]);
            const silent = writesTo(-43_001).filter(method => method === 'sendMessage').length;
            const promoted = yield* db
                .select()
                .from(signup)
                .where(eq(signup.sessionId, requiredId(game?.id)));
            yield* approver.type('/menu');
            yield* approver.tap('👥 Групи');
            yield* approver.tap('Games');
            const screen = approver.screen();
            yield* approver.tap('🔔 Кликати з резерву без мене');
            expect(approver.screen().text).toBe(
                '👥 <b>Games</b>\nПишу в групу тільки після твого ✅. Коли звільняється місце, автоматично пишу гравцям з резерву.'
            );
            yield* testClock.advanceNow(3000);
            yield* vote(43_011, [0]);
            yield* testClock.advanceNow(3000);
            yield* vote(43_012, [1]);
            const loud = sentTo(-43_001).filter(call => call.method === 'sendMessage');

            expect(promoted.map(row => row.status).toSorted()).toEqual(['in', 'out']);
            expect(silent).toBe(0);
            expect(screen.text).toBe('👥 <b>Games</b>\nПишу в групу тільки після твого ✅.');
            expect(loud).toHaveLength(1);
            expect(String(loud[0]?.payload.text)).toContain('звільнилося місце');
        })
    );

    it.effect('sends the notice of a switched off group to the admin to forward', () =>
        record(function* ({ twoAdmins, sentTo }) {
            const db = yield* DbService;
            const { approver } = yield* twoAdmins('switch-off', 4311, -43_011);
            yield* approver.type('/newgame');
            yield* approver.tap('✅ Надіслати');
            yield* db.update(telegramChat).set({ isPosting: false }).where(eq(telegramChat.chatId, -43_011n));
            const start = sentTo(-43_011).length;
            yield* approver.type('/games');
            yield* approver.tap('Пт 27.11 19:00');
            yield* approver.tap('🕖 Час');
            yield* approver.tap('19:30');
            yield* approver.tap('✅ Змінити й надіслати мені');

            expect(sentTo(-43_011)).toHaveLength(start);
            expect(approver.seen().some(message => message.text.includes('🕐 Час: 19:00 → 19:30') && message.text.includes('↪️'))).toBe(
                true
            );
        })
    );

    it.effect('drops what was proposed before the group was opened', () =>
        record(function* ({ twoAdmins, sentTo }) {
            const actionSummaryService = yield* ActionSummaryService;
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const { approver, communityId } = yield* twoAdmins('switch-drain', 4321, -43_021);
            yield* linkGroup(communityId, { chatId: -43_021, title: 'Games', isPosting: false });
            const action = {
                _tag: 'create_session' as const,
                localDate: '2026-12-11',
                localTime: '19:00',
                venueId: null,
                capacityMax: null,
                title: null,
                announce: true,
                chatId: '-43021'
            };
            const summary = yield* actionSummaryService.describe(action, LocaleEnum.UK, communityId);
            const actionId = yield* proposalService.propose({ communityId, tgUserId: 4321n, action, summary });
            yield* approver.type('/menu');
            yield* approver.tap('👥 Групи');
            yield* approver.tap('Games');
            yield* approver.tap('📣 Писати в групу після мого ✅');
            yield* approver.press(`act:${actionId}:y`);
            const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

            expect(row?.status).toBe('expired');
            expect(approver.screen().text).toBe('Час на підтвердження минув.');
            expect(sentTo(-43_021)).toEqual([]);
        })
    );
});

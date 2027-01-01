import { layer, expect } from '@effect/vitest';
import { type SessionIdType, ChatPurposeEnum, SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { ProposalService, PollClosureService, TelegramAccountService } from '@rondo/core';
import { seedGame, linkGroup } from '@rondo/core/testing';
import {
    DbService,
    telegramChat,
    session,
    telegramPoll,
    pendingAction,
    community,
    messageRef,
    MessagePurposeEnum,
    PendingActionStatusEnum
} from '@rondo/db';
import { recordingTest, makeRecorder, interruptSend, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { ApprovalService } from '../../src/approval/service/approval.service.ts';
import { DecisionOutcomeService } from '../../src/approval/service/decision-outcome.service.ts';
import { runMaintenance } from '../../src/update/task/run-maintenance.task.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';

const night = new Date('2026-11-28T03:00:00Z');

const closeButton = '🔒 Закрити опитування';

const switchOff = Effect.fn('test.switchOff')(function* (chatId: number) {
    const db = yield* DbService;
    yield* db
        .update(telegramChat)
        .set({ isPosting: false })
        .where(eq(telegramChat.chatId, BigInt(chatId)));
});

const setStatus = Effect.fn('test.setStatus')(function* (sessionId: SessionIdType, status: SessionStatusEnum) {
    const db = yield* DbService;
    yield* db.update(session).set({ status }).where(eq(session.id, sessionId));
});

const isPollClosed = Effect.fn('test.isPollClosed')(function* (sessionId: SessionIdType) {
    const db = yield* DbService;
    const polls = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));

    return polls.every(poll => poll.closedAt instanceof Date);
});

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const methodsTo = (chatId: number) => recorder.calls.filter(call => call.payload.chat_id === chatId).map(call => call.method);
    const posted = Effect.fn('test.postedGame')(function* (slug: string, adminId: number, chatId: number) {
        const { communityId } = yield* seasonFixture.seedSeason(slug, { groupChatId: chatId, adminId });
        yield* seasonFixture.grantOrganizer(communityId, adminId + 1);
        const approver = conversation(recorder, adminNumbered(adminId));
        const helper = conversation(recorder, adminNumbered(adminId + 1));
        yield* approver.type('/newgame');
        yield* approver.tap('✅ Надіслати');
        const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

        return { communityId, approver, helper, sessionId: requiredId(game?.id) };
    });

    const outdated = Effect.fn('test.outdated')(function* (slug: string, chatId: number) {
        const proposalService = yield* ProposalService;
        const { communityId, sessionId } = yield* seedGame(slug);
        yield* linkGroup(communityId, { chatId });
        const preview = { html: 'old', targets: [{ chatId: String(chatId), topicId: null }] };
        const action = { _tag: 'update_session', sessionId, localTime: '20:00', notify: true, preview } as const;
        const actionId = yield* proposalService.propose({ communityId, tgUserId: 77n, action, summary: 'change' });
        const helper = conversation(recorder, adminNumbered(77));
        const approver = conversation(recorder, adminNumbered(42));
        yield* helper.press(`act:${actionId}:y`);
        return { helper, approver, actionId };
    });

    return { recorder, methodsTo, posted, outdated };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('poll and notice approvals', it => {
    const player = adminNumbered(77);

    it.effect('closes an interrupted approval preview but keeps a request whose buttons may have arrived', () =>
        record(function* ({ recorder }) {
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('approval-deadline');
            yield* linkGroup(communityId, { chatId: -2301 });
            yield* linkGroup(communityId, { chatId: -2302, purpose: ChatPurposeEnum.OTHER });
            yield* db.insert(telegramPoll).values({ pollId: 'original', chatId: -2301n, messageId: 2, sessionId, options: ['in', 'out'] });
            const helper = conversation(recorder, player);
            const action = { _tag: 'forward_poll', sessionId, chatId: '-2302' } as const;
            const interrupt = (method: string) =>
                Effect.gen(function* () {
                    const actionId = yield* proposalService.propose({ communityId, tgUserId: 77n, action, summary: 'forward' });
                    yield* interruptSend(helper.press(`act:${actionId}:y`), method);
                    const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

                    return row;
                });

            const preview = yield* interrupt('forwardMessage');
            expect(preview).toMatchObject({ status: 'failed', result: { failure: { code: 'unexpected' } } });
            const retry = `act:${preview?.id}:y`;
            const stranger = conversation(recorder, adminNumbered(88));
            const before = recorder.calls.length;
            yield* stranger.press(retry);
            expect(recorder.calls.slice(before).map(call => call.method)).toEqual(['answerCallbackQuery']);

            for (const [locale, reason] of [
                ['uk', 'Не вдалося передати запит організатору. У групу нічого не надіслано.'],
                ['en', 'I couldn’t reach the organiser. Nothing sent to the group.']
            ] as const) {
                const requester = conversation(recorder, adminNumbered(77, locale));
                const start = recorder.calls.length;
                yield* requester.press(retry);
                expect(recorder.calls.slice(start).map(call => call.method)).toEqual(['answerCallbackQuery', 'editMessageText']);
                expect(requester.screen().text).toContain(reason);
                expect(requester.screen().buttons).toEqual([]);
            }

            const buttons = yield* interrupt('sendMessage');
            expect(buttons).toMatchObject({ status: 'proposed', approverTgUserId: 42n, result: null });
        })
    );

    it.effect('reports an interrupted refresh on the original withdraw button', () =>
        record(function* ({ outdated }) {
            const { helper, approver, actionId } = yield* outdated('interrupted-refresh', -2304);
            const approval = yield* ApprovalService.make.pipe(
                Effect.updateService(TelegramAccountService, accounts => ({ ...accounts, namesOf: () => Effect.interrupt }))
            );
            const decisions = yield* DecisionOutcomeService.make.pipe(Effect.provideService(ApprovalService, approval));
            const refresh = yield* approver
                .press(`act:${actionId}:y`)
                .pipe(Effect.provideService(DecisionOutcomeService, decisions), Effect.exit);
            expect(refresh._tag).toBe('Failure');
            yield* helper.tap('Відкликати запит');

            expect(helper.screen().text).toContain('Не вдалося передати запит організатору. У групу нічого не надіслано.');
            expect(helper.screen().buttons).toEqual([]);
        })
    );

    it.effect('shows a failure when the refreshed approval button could not be delivered', () =>
        record(function* ({ recorder, outdated }) {
            const { approver, actionId } = yield* outdated('approval-refresh', -2303);
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
            yield* approver.press(`act:${actionId}:y`).pipe(Effect.ensuring(Effect.sync(() => recorder.failures.delete('sendMessage'))));

            expect(approver.screen().text).toContain('Організатор ще не відкривав бота');
            expect(approver.screen().text).not.toContain('з новим ✅');
            expect(approver.screen().buttons).toEqual([]);
        })
    );

    it.effect('replaces an interrupted offer to close a poll once', () =>
        record(function* ({ recorder }) {
            const { offerClosure } = yield* ApprovalService;

            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('closure-deadline');
            yield* linkGroup(communityId, { chatId: -2300 });
            yield* db.insert(telegramPoll).values({ pollId: 'closure', chatId: -2300n, messageId: 1, sessionId, options: ['in', 'out'] });
            const offer = offerClosure(sessionId, false);
            const before = recorder.calls.length;
            yield* interruptSend(offer, 'sendMessage');
            yield* offer;
            yield* offer;
            expect(recorder.calls.slice(before)).toMatchObject([{ method: 'sendMessage', payload: { chat_id: 42 } }]);
        })
    );
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('a poll that stays open', it => {
    it.effect('is told to the approver once after the game, and their one tap closes it while the group is off, and nothing else', () =>
        record(function* ({ posted, methodsTo }) {
            const pollClosureService = yield* PollClosureService;
            const db = yield* DbService;
            const { approver, helper, sessionId, communityId } = yield* posted('open-night', 4501, -45_001);
            yield* switchOff(-45_001);
            yield* setStatus(sessionId, SessionStatusEnum.PLAYED);
            const before = approver.seen().length;
            const heard = helper.seen().length;
            const written = methodsTo(-45_001).length;
            yield* runMaintenance(night);
            const told = approver.screen();
            yield* runMaintenance(night);
            const count = approver.seen().length - before;
            yield* linkGroup(communityId, { chatId: -45_001, title: 'Games' });
            const retried = yield* pollClosureService.closeFinished(20_000);
            yield* switchOff(-45_001);
            yield* helper.press(told.buttons[0]?.[0]?.callback_data ?? '');
            const early = methodsTo(-45_001).length;
            yield* approver.tapOn(told, closeButton);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.kind, 'close_poll'));

            expect(told.text).toContain('Опитування гри Пт 27.11 19:00 · North Arena ще відкрите в «Games».');
            expect(recorded.labelsOf(told)).toEqual([closeButton]);
            expect(count).toBe(1);
            expect(helper.seen()).toHaveLength(heard);
            expect(retried).toEqual([]);
            expect(early).toBe(written);
            expect(methodsTo(-45_001).slice(written)).toEqual(['stopPoll']);
            expect(yield* isPollClosed(sessionId)).toBe(true);
            expect(rows[0]?.payload).toMatchObject({ closes: { chatIds: ['-45001'] } });
            expect(approver.seen().find(message => message.id === told.id)?.text).toContain('Виконано ✅');
        })
    );

    it.effect('keeps its button until the approver answers, also after the group was opened, and comes back after a failed tap', () =>
        record(function* ({ posted, recorder }) {
            const { approver, sessionId } = yield* posted('open-failed', 4511, -45_011);
            yield* switchOff(-45_011);
            yield* setStatus(sessionId, SessionStatusEnum.PLAYED);
            yield* runMaintenance(night);
            const told = approver.screen();
            yield* approver.press('g:p:1:-45011');
            yield* switchOff(-45_011);
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Gateway', { error_code: 502 }));
            yield* approver.tapOn(told, closeButton);
            recorder.failures.delete('stopPoll');
            const failed = approver.seen().find(message => message.id === told.id)?.text;
            const again = approver.seen().at(-1);
            yield* approver.tapOn(again ?? told, closeButton);

            expect(failed).toContain('Не вдалося закрити опитування');
            expect(again?.id).not.toBe(told.id);
            expect(yield* isPollClosed(sessionId)).toBe(true);
        })
    );

    it.effect('is offered again by the nightly job when the offer ran out without an answer', () =>
        record(function* ({ posted }) {
            const db = yield* DbService;
            const { approver, sessionId } = yield* posted('open-ran-out', 4691, -46_911);
            yield* switchOff(-46_911);
            yield* setStatus(sessionId, SessionStatusEnum.PLAYED);
            yield* runMaintenance(night);
            const told = approver.screen();
            yield* db.update(pendingAction).set({ status: PendingActionStatusEnum.EXPIRED }).where(eq(pendingAction.kind, 'close_poll'));
            yield* runMaintenance(night);
            const again = approver.screen();

            expect(again.id).not.toBe(told.id);
            expect(recorded.labelsOf(again)).toEqual([closeButton]);
        })
    );

    it.effect('is told without a button for a group that is not linked any more, and to the owners when there is no approver', () =>
        record(function* ({ posted, recorder }) {
            const db = yield* DbService;
            const gone = yield* posted('open-unlinked', 4521, -45_021);
            yield* db.delete(telegramChat).where(eq(telegramChat.chatId, -45_021n));
            yield* setStatus(gone.sessionId, SessionStatusEnum.PLAYED);
            const orphan = yield* posted('open-orphan', 4531, -45_031);
            yield* db.update(community).set({ approverTgUserId: null }).where(eq(community.id, orphan.communityId));
            yield* setStatus(orphan.sessionId, SessionStatusEnum.CANCELLED);
            const owner = conversation(recorder, adminNumbered(42));
            const before = owner.seen().length;
            const heard = orphan.approver.seen().length;
            yield* runMaintenance(night);
            yield* runMaintenance(night);
            const told = owner.seen().slice(before);

            expect(gone.approver.screen().text).toContain('ще відкрите в ❓.');
            expect(gone.approver.screen().buttons).toEqual([]);
            expect(told.map(message => message.text)).toEqual(['🔓 Опитування гри Пт 27.11 19:00 · North Arena ще відкрите в «Games».']);
            expect(told[0]?.buttons).toEqual([]);
            expect(orphan.approver.seen()).toHaveLength(heard);
        })
    );

    it.effect('is offered at the cancellation, and the nightly job does not tell it again', () =>
        record(function* ({ posted }) {
            const { approver, helper, sessionId } = yield* posted('open-cancel', 4541, -45_041);
            yield* switchOff(-45_041);
            yield* helper.type('/games');
            yield* helper.tap('Пт 27.11 19:00');
            yield* helper.tap('✖️ Скасувати гру');
            yield* helper.tap('Погода');
            const asked = helper.screen().text;
            yield* helper.tap('без повідомлення');
            const offered = approver.screen();
            const count = approver.seen().length;
            yield* runMaintenance(night);
            const after = approver.seen().length;
            yield* approver.tap(closeButton);

            expect(asked).toContain('Опитування ще відкрите в «Games»: туди зараз не пишу.');
            expect(asked).not.toContain('закриється');
            expect(asked).not.toContain('Закриється');
            expect(helper.screen().text).toContain('Опитування ще відкрите в «Games»');
            expect(recorded.labelsOf(offered)).toEqual([closeButton]);
            expect(after).toBe(count);
            expect(yield* isPollClosed(sessionId)).toBe(true);
        })
    );

    it.effect('keeps the game label on a requester’s receipt after deletion', () =>
        record(function* ({ posted, recorder, methodsTo }) {
            const { approver, sessionId } = yield* posted('delete-receipt', 4553, -45_053);
            const helper = conversation(recorder, 4554, 'en');
            yield* helper.type('/games');
            yield* helper.tap('Fri 27 Nov 19:00');
            yield* helper.tap('🗑 Delete game');
            yield* helper.tap('🗑 Delete permanently');
            yield* approver.tap('✅');
            expect(methodsTo(-45_053)).toContain('stopPoll');
            expect(helper.screen().text).toContain('🗑 Delete game: Fri 27 Nov 19:00');
            expect(helper.screen().text).not.toContain(sessionId);
        })
    );

    it.effect('is offered at the deletion, and the game goes with it', () =>
        record(function* ({ posted, methodsTo }) {
            const { approver, helper, communityId } = yield* posted('open-delete', 4551, -45_051);
            yield* switchOff(-45_051);
            const written = methodsTo(-45_051).length;
            yield* helper.type('/games');
            yield* helper.tap('Пт 27.11 19:00');
            yield* helper.tap('🗑 Видалити');
            const asked = helper.screen().text;
            yield* helper.tap('🗑 Видалити назавжди');
            const waiting = helper.screen().text;
            const offered = approver.screen();
            const kept = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            yield* approver.tap('🗑 Закрити й видалити');

            expect(asked).toContain('Опитування ще відкрите в «Games»');
            expect(asked).not.toMatch(/акриється/u);
            expect(waiting).toContain('Закрити його й видалити гру може тільки організатор.');
            expect(waiting).not.toContain('Режим цієї групи');
            expect(recorded.labelsOf(offered)).toEqual(['🗑 Закрити й видалити']);
            expect(kept).toHaveLength(1);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toEqual([]);
            expect(methodsTo(-45_051).slice(written)).toEqual(['stopPoll']);
        })
    );

    it.effect('is offered once while that offer waits, and the deletion is offered until the day of the game ends', () =>
        record(function* ({ posted }) {
            const { approver, helper, sessionId, communityId } = yield* posted('open-again', 4601, -46_001);
            yield* switchOff(-46_001);
            const remove = Effect.suspend(() =>
                helper
                    .type('/games')
                    .pipe(
                        Effect.andThen(Effect.suspend(() => helper.tap('Пт 27.11 19:00'))),
                        Effect.andThen(Effect.suspend(() => helper.tap('🗑 Видалити'))),
                        Effect.andThen(Effect.suspend(() => helper.tap('🗑 Видалити назавжди')))
                    )
            );
            const before = approver.seen().length;
            yield* remove;
            const offered = approver.screen();
            yield* remove;
            const count = approver.seen().length - before;
            yield* testClock.advanceNow(40 * 60 * 60_000);
            yield* approver.tapOn(offered, '🗑 Закрити й видалити');
            const fallback = approver.seen().at(-1) ?? offered;
            yield* approver.tapOn(fallback, closeButton);

            expect(count).toBe(1);
            expect(recorded.labelsOf(fallback)).toEqual([closeButton]);
            expect(yield* isPollClosed(sessionId)).toBe(true);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toHaveLength(1);
        })
    );

    it.effect(
        'is offered again by the job when the approver was not reached, appears later or the group is linked, and after its time',
        () =>
            record(function* ({ posted, recorder }) {
                const db = yield* DbService;
                const { approver, sessionId, communityId } = yield* posted('open-later', 4611, -46_011);
                const owner = conversation(recorder, adminNumbered(42));
                yield* switchOff(-46_011);
                yield* setStatus(sessionId, SessionStatusEnum.PLAYED);
                yield* db.update(community).set({ approverTgUserId: null }).where(eq(community.id, communityId));
                const before = owner.seen().length;
                yield* runMaintenance(night);
                yield* runMaintenance(night);
                const ownersTold = owner.seen().length - before;
                yield* db.update(community).set({ approverTgUserId: 4611n }).where(eq(community.id, communityId));
                recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden: bot was blocked by the user', { error_code: 403 }));
                yield* runMaintenance(night);
                recorder.failures.delete('sendMessage');
                yield* db.delete(telegramChat).where(eq(telegramChat.chatId, -46_011n));
                yield* runMaintenance(night);
                yield* linkGroup(communityId, { chatId: -46_011, title: 'Games', isPosting: false });
                yield* runMaintenance(night);
                const told = approver.screen();
                const count = approver.seen().length;
                yield* runMaintenance(night);
                const same = approver.seen().length;
                yield* testClock.advanceNow(31 * 24 * 60 * 60_000);
                yield* approver.tapOn(told, closeButton);
                const fresh = approver.seen().at(-1) ?? told;
                yield* approver.tapOn(fresh, closeButton);

                expect(ownersTold).toBe(1);
                expect(recorded.labelsOf(told)).toEqual([closeButton]);
                expect(same).toBe(count);
                expect(fresh.id).not.toBe(told.id);
                expect(yield* isPollClosed(sessionId)).toBe(true);
            })
    );

    it.effect('that was found before the time of the job ran out is still offered', () =>
        record(function* ({ posted, recorder }) {
            const pollClosureService = yield* PollClosureService;
            const db = yield* DbService;
            const { sessionId } = yield* posted('open-timeout', 4621, -46_021);
            yield* switchOff(-46_021);
            yield* setStatus(sessionId, SessionStatusEnum.PLAYED);
            const { sessionId: slow } = yield* posted('open-slow', 4631, -46_031);
            yield* setStatus(slow, SessionStatusEnum.CANCELLED);
            yield* db.update(telegramPoll).set({ chatId: 4631n }).where(eq(telegramPoll.sessionId, slow));
            yield* db.delete(messageRef).where(eq(messageRef.entityId, slow));
            recorder.failures.set(
                'stopPoll',
                refusal('stopPoll', 'Too Many Requests: retry after 2', { error_code: 429, parameters: { retry_after: 2 } })
            );
            const left = yield* pollClosureService.closeFinished(1500);
            recorder.failures.delete('stopPoll');

            expect(left).toContain(sessionId);
        })
    );

    it.effect('gets a fresh button when a copy was recorded after the approver was told', () =>
        record(function* ({ posted, methodsTo }) {
            const db = yield* DbService;
            const { approver, communityId, sessionId } = yield* posted('open-copy', 4561, -45_061);
            yield* switchOff(-45_061);
            yield* setStatus(sessionId, SessionStatusEnum.CANCELLED);
            yield* runMaintenance(night);
            const told = approver.screen();
            yield* linkGroup(communityId, { chatId: -45_062, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            yield* db
                .insert(messageRef)
                .values({ chatId: -45_062n, messageId: 900, purpose: MessagePurposeEnum.POLL, entityType: 'session', entityId: sessionId });
            yield* approver.tapOn(told, closeButton);
            const early = methodsTo(-45_061).includes('stopPoll');
            const fresh = approver.seen().at(-1) ?? told;
            yield* approver.tapOn(fresh, closeButton);

            expect(early).toBe(false);
            expect(fresh.text).toContain('«Second»');
            expect(yield* isPollClosed(sessionId)).toBe(true);
        })
    );
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('the words around a post', it => {
    it.effect('say nothing about a poll the game does not have', () =>
        record(function* ({ posted }) {
            const { approver, sessionId } = yield* posted('words-none', 4571, -45_071);
            const db = yield* DbService;
            yield* db.delete(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));
            yield* approver.type('/games');
            yield* approver.tap('Пт 27.11 19:00');
            yield* approver.tap('✖️ Скасувати гру');
            yield* approver.tap('Погода');

            expect(approver.screen().text).not.toMatch(/опитування/iu);
        })
    );

    it.effect('name the pin of a poll', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('words-pin', { groupChatId: -45_081, adminId: 4581 });
            const admin = conversation(recorder, adminNumbered(4581));
            yield* admin.type('/newgame');

            expect(admin.screen().text).toContain('📌 Закріплю, під ним список гравців');
        })
    );
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('a request that is withdrawn', it => {
    it.effect('is over for the approver, who is told, and cannot be withdrawn after the answer', () =>
        record(function* ({ recorder, methodsTo }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('withdraw', { groupChatId: -45_091, adminId: 4591 });
            yield* seasonFixture.grantOrganizer(communityId, 4592);
            const approver = conversation(recorder, adminNumbered(4591));
            const helper = conversation(recorder, adminNumbered(4592));
            const ask = () => helper.type('/newgame').pipe(Effect.andThen(helper.tap('✅ Надіслати в «Games»')));
            yield* ask();
            const request = approver.screen();
            const own = helper.screen();
            yield* helper.tapOn(own, '↩️ Відкликати запит');
            const withdrawn = helper.screen().text;
            const told = approver.seen().at(-1)?.text;
            yield* approver.tapOn(request, '✅ Надіслати в «Games»');
            const nothing = methodsTo(-45_091);
            yield* ask();
            const second = helper.screen();
            yield* approver.tapOn(approver.seen().at(-1) ?? request, '✅ Надіслати в «Games»');
            yield* helper.tapOn(second, '↩️ Відкликати запит');
            const rows = yield* db
                .select()
                .from(pendingAction)
                .where(eq(pendingAction.communityId, communityId))
                .orderBy(pendingAction.createdAt);

            expect(rows.map(row => row.status)).toEqual(['rejected', 'confirmed']);
            expect(withdrawn).toBe('Скасовано, нічого не змінено.');
            expect(told).toContain('↩️ Запит відкликано. У групу нічого не надіслано.');
            expect(nothing).toEqual([]);
            expect(methodsTo(-45_091)).toContain('sendPoll');
            expect(approver.seen().filter(message => message.text.includes('відкликано'))).toHaveLength(1);
        })
    );
});

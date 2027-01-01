import { expect, layer } from '@effect/vitest';
import {
    type ActionIdType,
    type SessionIdType,
    type ActionSchema,
    CancelReasonEnum,
    ChatPurposeEnum,
    SessionStatusEnum
} from '@rondo/contracts';
import { DbService, messageRef, session, telegramChat, telegramPoll, MessagePurposeEnum } from '@rondo/db';
import { refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { GroupService } from '../../src/group/service/group.service.ts';
import { PollClosureService } from '../../src/signup/service/poll-closure.service.ts';
import { CoreTestLayer, linkGroup, proposeAs } from '../../src/testing.ts';
import { decidedAt } from '../@generic/constant/decided-at.constant.ts';
import { actionRow } from '../@generic/util/action-row.util.ts';
import { answerAs } from '../@generic/util/answer-as.util.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';
import { helpedGroup } from '../@generic/util/helped-group.util.ts';
import { helped } from '../@generic/util/helped.util.ts';

const cancel = (id: SessionIdType): typeof ActionSchema.Type => ({
    _tag: 'cancel_session',
    sessionId: id,
    reason: CancelReasonEnum.WEATHER,
    notify: false
});

const summaryOf = (actionId: ActionIdType) => actionRow(actionId).pipe(Effect.map(row => row?.summary));

layer(CoreTestLayer, { timeout: 60_000 })('closing a poll', it => {
    it.effect('needs the approver when a copy is in a linked group, and the nightly job needs that stored', () =>
        helpedGroup(function* ({ sentTo, recorder }) {
            const pollClosureService = yield* PollClosureService;
            const db = yield* DbService;
            const { sessionId, ask } = yield* helped('guard-close', -9031, 9031);
            const other = yield* helped('guard-close-private', -9032, 9032);
            yield* db.insert(telegramPoll).values([
                { pollId: 'guard-copied', chatId: 9031n, messageId: 31, sessionId, options: ['in', 'out'] },
                { pollId: 'guard-private', chatId: 9032n, messageId: 32, sessionId: other.sessionId, options: ['in', 'out'] }
            ]);
            yield* db
                .insert(messageRef)
                .values({ chatId: -9031n, messageId: 310, purpose: MessagePurposeEnum.POLL, entityType: 'session', entityId: sessionId });
            const copied = yield* ask(cancel(sessionId));
            const awaiting = yield* answerAs(copied, 9031n, { now: decidedAt });
            const separate = yield* other.ask(cancel(other.sessionId));
            const alone = yield* answerAs(separate, 9032n, { now: decidedAt });
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* pollClosureService.closeFinished(20_000);
            const unapproved = sentTo(9031, 'stopPoll');
            yield* db.update(session).set({ status: SessionStatusEnum.OPEN }).where(eq(session.id, sessionId));
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Gateway', { error_code: 502 }));
            yield* answerAs(copied, 42n, { now: decidedAt });
            recorder.failures.delete('stopPoll');
            const tried = sentTo(9031, 'stopPoll');
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* pollClosureService.closeFinished(20_000);
            const restored = sentTo(9031, 'stopPoll');
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            yield* pollClosureService.closeFinished(20_000);

            expect(awaiting).toMatchObject({ _tag: 'awaiting', request: { groups: ['Main'] } });
            expect(awaiting._tag === 'awaiting' ? awaiting.request.summary : '').toContain('Опитування закриється і в пересланих копіях');
            expect(alone._tag).toBe('done');
            expect(sentTo(9032, 'stopPoll')).toBe(1);
            expect(unapproved).toBe(0);
            expect(tried).toBe(1);
            expect(restored).toBe(1);
            expect(sentTo(9031, 'stopPoll')).toBe(2);
        })
    );

    it.effect('after the game is covered by the ✅ of the poll in each of its groups, while the bot may write there', () =>
        helpedGroup(function* ({ sentTo }) {
            const pollClosureService = yield* PollClosureService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('guard-after', -9101, 9101);
            yield* linkGroup(communityId, { chatId: -9102, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            const announce: typeof ActionSchema.Type = { _tag: 'announce_session', sessionId, chatId: '-9101' };
            const shown = yield* proposeAs(communityId, 42n, announce).pipe(Effect.flatMap(actionId => summaryOf(actionId)));
            yield* confirmAsOwner(communityId, announce);
            yield* confirmAsOwner(communityId, {
                _tag: 'create_session',
                localDate: '2026-12-05',
                localTime: '19:00',
                venueId: null,
                capacityMax: null,
                title: null,
                announce: true,
                chatId: '-9101'
            });
            const stops = () => sentTo(-9101, 'stopPoll');
            const copy = yield* db
                .insert(messageRef)
                .values({ chatId: -9102n, messageId: 910, purpose: MessagePurposeEnum.POLL, entityType: 'session', entityId: sessionId })
                .returning();
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.communityId, communityId));
            yield* linkGroup(communityId, { chatId: -9101, isPosting: false });
            yield* pollClosureService.closeFinished(20_000);
            const whileOff = stops();
            yield* linkGroup(communityId, { chatId: -9101 });
            yield* pollClosureService.closeFinished(20_000);
            const created = stops();
            yield* db.update(session).set({ status: SessionStatusEnum.OPEN }).where(eq(session.id, sessionId));
            yield* db.delete(messageRef).where(eq(messageRef.chatId, -9102n));
            const forward: typeof ActionSchema.Type = { _tag: 'forward_poll', sessionId, chatId: '-9102' };
            const forwarded = yield* confirmAsOwner(communityId, forward);
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            yield* pollClosureService.closeFinished(20_000);
            const cancelled = stops();
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* pollClosureService.closeFinished(20_000);

            expect(copy).toHaveLength(1);
            expect(shown).toContain('«Main», закріплю й закрию після гри');
            expect(whileOff).toBe(0);
            expect(created).toBe(1);
            expect(forwarded._tag).toBe('done');
            expect(cancelled).toBe(1);
            expect(stops()).toBe(2);
        })
    );

    it.effect('follows a group that became a supergroup, and not a ✅ of who is no longer the approver', () =>
        helpedGroup(function* ({ sentTo }) {
            const pollClosureService = yield* PollClosureService;
            const groupService = yield* GroupService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('guard-after-move', -9111, 9111);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9111' });
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* groupService.move(-9111n, -91_110n);
            yield* linkGroup(communityId, { chatId: -91_110 }, 9111);
            yield* pollClosureService.closeFinished(20_000);
            const replaced = sentTo(-91_110, 'stopPoll');
            yield* linkGroup(communityId, { chatId: -91_110 }, 42);
            yield* pollClosureService.closeFinished(20_000);

            expect(replaced).toBe(0);
            expect(sentTo(-91_110, 'stopPoll')).toBe(1);
        })
    );

    it.effect('leaves the poll of a switched off group open and says where', () =>
        helpedGroup(function* ({ sentTo }) {
            const { communityId, sessionId } = yield* helped('guard-off', -9041, 9041);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId });
            yield* linkGroup(communityId, { chatId: -9041, isPosting: false });
            const done = yield* confirmAsOwner(communityId, {
                _tag: 'cancel_session',
                sessionId,
                reason: CancelReasonEnum.WEATHER,
                notify: false
            });

            expect(done).toMatchObject({ _tag: 'done', openIn: '«Main»' });
            expect(sentTo(-9041, 'stopPoll')).toBe(0);
        })
    );
});

const epoch = new Date(0);

const copyIn = Effect.fn('test.copyIn')(function* (sessionId: SessionIdType, chatId: number) {
    const db = yield* DbService;
    yield* db
        .insert(messageRef)
        .values({ chatId: BigInt(chatId), messageId: 900, purpose: MessagePurposeEnum.POLL, entityType: 'session', entityId: sessionId });
});

const gameStatus = Effect.fn('test.gameStatus')(function* (sessionId: SessionIdType) {
    const db = yield* DbService;
    const [row] = yield* db.select({ status: session.status }).from(session).where(eq(session.id, sessionId));

    return row?.status;
});

layer(CoreTestLayer, { timeout: 60_000 })('the terms of a closure', it => {
    it.effect('refuse a poll whose copy is in a group that is not linked any more, and say it stays open', () =>
        helpedGroup(function* ({ sentTo }) {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('terms-unlinked', -9201, 9201);
            yield* db.insert(telegramPoll).values({ pollId: 'terms-unlinked', chatId: 42n, messageId: 1, sessionId, options: ['in'] });
            yield* copyIn(sessionId, -9201);
            yield* db.delete(telegramChat).where(eq(telegramChat.chatId, -9201n));
            const before = sentTo(42, 'stopPoll');
            const done = yield* confirmAsOwner(communityId, cancel(sessionId));

            expect(done).toMatchObject({ _tag: 'done', openIn: '❓' });
            expect(sentTo(42, 'stopPoll')).toBe(before);
        })
    );

    it.effect('are the poll and the groups that were shown, for the ✅ and for the nightly job', () =>
        helpedGroup(function* ({ recorder, sentTo }) {
            const pollClosureService = yield* PollClosureService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('terms-shown', -9211, 9211);
            yield* linkGroup(communityId, { chatId: -9212, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9211' });
            const shown = yield* proposeAs(communityId, 42n, cancel(sessionId));
            const row = yield* actionRow(shown);
            yield* copyIn(sessionId, -9212);
            const changed = yield* answerAs(shown, 42n, { now: epoch });
            const status = yield* gameStatus(sessionId);
            yield* db.delete(messageRef).where(eq(messageRef.chatId, -9212n));
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Gateway', { error_code: 502 }));
            yield* confirmAsOwner(communityId, cancel(sessionId));
            recorder.failures.delete('stopPoll');
            const tried = sentTo(-9211, 'stopPoll');
            yield* copyIn(sessionId, -9212);
            yield* pollClosureService.closeFinished(20_000);

            expect(row?.payload).toMatchObject({ closes: { chatIds: ['-9211'] } });
            expect(row?.summary).toContain('в пересланих копіях: «Main»');
            expect(changed).toMatchObject({ failure: { code: 'preview_changed' } });
            expect(status).toBe('open');
            expect(tried).toBe(1);
            expect(sentTo(-9211, 'stopPoll')).toBe(1);
        })
    );

    it.effect('of a played game are those of the very poll that got the ✅', () =>
        helpedGroup(function* ({ sentTo }) {
            const pollClosureService = yield* PollClosureService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('terms-poll', -9221, 9221);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9221' });
            yield* db.update(telegramPoll).set({ closedAt: decidedAt }).where(eq(telegramPoll.sessionId, sessionId));
            yield* db.insert(telegramPoll).values({ pollId: 'terms-other', chatId: -9221n, messageId: 99, sessionId, options: ['in'] });
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* pollClosureService.closeFinished(20_000);

            expect(sentTo(-9221, 'stopPoll')).toBe(0);
        })
    );
});

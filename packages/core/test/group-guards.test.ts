import { expect, layer } from '@effect/vitest';
import { DbService, messageRef, session, telegramChat, telegramPoll } from '@rondo/db';
import { refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { setChatSwitch } from '../src/community/chat-links';
import { CommunityService } from '../src/community/service/community.service.ts';
import { closeFinishedPolls } from '../src/signups/signup.service';
import { writeToChat } from '../src/telegram/write-to-chat';
import { CoreTestLayer } from '../src/testing.ts';
import { ownerApproval } from '../src/testing/constant/owner-approval.constant.ts';
import { linkGroup } from '../src/testing/util/link-group.util.ts';
import { proposeAs } from '../src/testing/util/propose-as.util.ts';
import { seedCommunity } from '../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../src/testing/util/seed-config.util.ts';

import { confirmAsOwner } from './@generic/util/confirm-as-owner.util.ts';
import { actionRow, decide, helped, helpedGroup } from './support/helped-group';

import type { ActionSchema } from '@rondo/contracts';

layer(CoreTestLayer, { timeout: 60_000 })('closing a poll', it => {
    it.effect('needs the approver when a copy is in a linked group, and the nightly job needs that stored', () =>
        helpedGroup(function* ({ sentTo, recorder }) {
            const db = yield* DbService;
            const { sessionId, ask } = yield* helped('guard-close', -9031, 9031);
            const other = yield* helped('guard-close-private', -9032, 9032);
            yield* db.insert(telegramPoll).values([
                { pollId: 'guard-copied', chatId: 9031n, messageId: 31, sessionId, options: ['in', 'out'] },
                { pollId: 'guard-private', chatId: 9032n, messageId: 32, sessionId: other.sessionId, options: ['in', 'out'] }
            ]);
            yield* db
                .insert(messageRef)
                .values({ chatId: -9031n, messageId: 310, purpose: 'poll', entityType: 'session', entityId: sessionId });
            const cancel = (id: string): typeof ActionSchema.Type => ({
                _tag: 'cancel_session',
                sessionId: id,
                reason: 'weather',
                notify: false
            });
            const copied = yield* ask(cancel(sessionId));
            const awaiting = yield* decide(copied, 9031n);
            const alone = yield* decide(yield* other.ask(cancel(other.sessionId)), 9032n);
            yield* db.update(session).set({ status: 'played' }).where(eq(session.id, sessionId));
            yield* closeFinishedPolls(20_000);
            const unapproved = sentTo(9031, 'stopPoll');
            yield* db.update(session).set({ status: 'open' }).where(eq(session.id, sessionId));
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Gateway', { error_code: 502 }));
            yield* decide(copied, 42n);
            recorder.failures.delete('stopPoll');
            const tried = sentTo(9031, 'stopPoll');
            yield* db.update(session).set({ status: 'played' }).where(eq(session.id, sessionId));
            yield* closeFinishedPolls(20_000);
            const restored = sentTo(9031, 'stopPoll');
            yield* db.update(session).set({ status: 'cancelled' }).where(eq(session.id, sessionId));
            yield* closeFinishedPolls(20_000);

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
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('guard-after', -9101, 9101);
            yield* linkGroup(communityId, { chatId: -9102, title: 'Second', purpose: 'other' });
            const summaryOf = (actionId: string) => actionRow(actionId).pipe(Effect.map(row => row?.summary));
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
                .values({ chatId: -9102n, messageId: 910, purpose: 'poll', entityType: 'session', entityId: sessionId })
                .returning();
            yield* db.update(session).set({ status: 'played' }).where(eq(session.communityId, communityId));
            yield* linkGroup(communityId, { chatId: -9101, isPosting: false });
            yield* closeFinishedPolls(20_000);
            const whileOff = stops();
            yield* linkGroup(communityId, { chatId: -9101 });
            yield* closeFinishedPolls(20_000);
            const created = stops();
            yield* db.update(session).set({ status: 'open' }).where(eq(session.id, sessionId));
            yield* db.delete(messageRef).where(eq(messageRef.chatId, -9102n));
            const forward: typeof ActionSchema.Type = { _tag: 'forward_poll', sessionId, chatId: '-9102' };
            const forwarded = yield* confirmAsOwner(communityId, forward);
            yield* db.update(session).set({ status: 'cancelled' }).where(eq(session.id, sessionId));
            yield* closeFinishedPolls(20_000);
            const cancelled = stops();
            yield* db.update(session).set({ status: 'played' }).where(eq(session.id, sessionId));
            yield* closeFinishedPolls(20_000);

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
            const communityService = yield* CommunityService;

            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('guard-after-move', -9111, 9111);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9111' });
            yield* db.update(session).set({ status: 'played' }).where(eq(session.id, sessionId));
            yield* communityService.moveChat(-9111n, -91_110n);
            yield* linkGroup(communityId, { chatId: -91_110 }, 9111);
            yield* closeFinishedPolls(20_000);
            const replaced = sentTo(-91_110, 'stopPoll');
            yield* linkGroup(communityId, { chatId: -91_110 }, 42);
            yield* closeFinishedPolls(20_000);

            expect(replaced).toBe(0);
            expect(sentTo(-91_110, 'stopPoll')).toBe(1);
        })
    );

    it.effect('leaves the poll of a switched off group open and says where', () =>
        helpedGroup(function* ({ sentTo }) {
            const { communityId, sessionId } = yield* helped('guard-off', -9041, 9041);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId });
            yield* linkGroup(communityId, { chatId: -9041, isPosting: false });
            const done = yield* confirmAsOwner(communityId, { _tag: 'cancel_session', sessionId, reason: 'weather', notify: false });

            expect(done).toMatchObject({ _tag: 'done', openIn: '«Main»' });
            expect(sentTo(-9041, 'stopPoll')).toBe(0);
        })
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('a group write in progress', it => {
    it.effect('stops when the group is switched off while a rate limit is waited out', () =>
        helpedGroup(function* ({ recorder, untilSent, sentTo }) {
            const { communityId } = yield* seedCommunity(seedConfig('guard-wait'));
            yield* linkGroup(communityId, { chatId: -9051 });
            recorder.failures.set(
                'sendMessage',
                refusal('sendMessage', 'Too Many Requests: retry after 2', { error_code: 429, parameters: { retry_after: 2 } })
            );
            const write = writeToChat({
                target: { chatId: -9051n, topicId: null },
                approval: ownerApproval,
                content: { _tag: 'text', html: 'x', hasLinkPreview: false }
            }).pipe(Effect.flip);
            const switchOff = Effect.gen(function* () {
                yield* untilSent(-9051, 'sendMessage');
                recorder.failures.delete('sendMessage');
                yield* linkGroup(communityId, { chatId: -9051, isPosting: false });
                yield* TestClock.adjust('3 seconds');
            });
            const [stopped] = yield* Effect.all([write, switchOff], { concurrency: 'unbounded' });

            expect(stopped).toMatchObject({ failure: { code: 'group_off' } });
            expect(sentTo(-9051, 'sendMessage')).toBe(1);
        })
    );

    it.effect('forwards the previewed poll and never one that took its place', () =>
        helpedGroup(function* ({ sentTo }) {
            const { communityId, sessionId } = yield* helped('guard-forward', -9061, 9061);
            yield* linkGroup(communityId, { chatId: -9062, title: 'Second', purpose: 'other' });
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId });
            const other = yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: '-9062', pollId: 'another' });

            expect(other).toMatchObject({ failure: { code: 'preview_changed' } });
            expect(sentTo(-9062, 'forwardMessage')).toBe(0);
        })
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('a request', it => {
    it.effect('ends 30 minutes later after the kick-off, and at a kick-off that was moved forward', () =>
        helpedGroup(function* () {
            const db = yield* DbService;
            const { sessionId, ask } = yield* helped('guard-time', -9071, 9071);
            const action: typeof ActionSchema.Type = { _tag: 'cancel_session', sessionId, reason: 'weather', notify: false };
            yield* db.insert(telegramPoll).values({ pollId: 'guard-time', chatId: -9071n, messageId: 71, sessionId, options: ['in'] });
            const moved = yield* ask(action);
            yield* decide(moved, 9071n);
            const atKickoff = yield* actionRow(moved);
            yield* db
                .update(session)
                .set({ startsAt: new Date('2026-12-01T12:00:00Z') })
                .where(eq(session.id, sessionId));
            const late = yield* decide(moved, 42n, new Date('2026-12-01T12:30:00Z'));
            yield* db
                .update(session)
                .set({ startsAt: new Date('2026-12-01T08:00:00Z') })
                .where(eq(session.id, sessionId));
            const started = yield* ask(action);
            yield* decide(started, 9071n);
            const afterKickoff = yield* actionRow(started);
            const intime = yield* decide(started, 42n, new Date('2026-12-01T10:20:00Z'));

            expect(atKickoff?.expiresAt.toISOString()).toBe('2026-12-04T18:00:00.000Z');
            expect(late._tag).toBe('expired');
            expect(afterKickoff?.expiresAt.toISOString()).toBe('2026-12-01T10:30:00.000Z');
            expect(intime._tag).toBe('done');
        })
    );

    it.effect('for another group survives the opening of this one', () =>
        helpedGroup(function* () {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('guard-drain', -9081, 9081);
            yield* linkGroup(communityId, { chatId: -9082, title: 'Second', purpose: 'other' });
            const here = yield* proposeAs(communityId, 42n, { _tag: 'announce_session', sessionId, chatId: '-9082' });
            const there = yield* proposeAs(communityId, 42n, { _tag: 'announce_session', sessionId, chatId: '-9081' });
            const person = yield* proposeAs(communityId, 42n, { _tag: 'create_person', displayName: 'X' });
            yield* setChatSwitch({ communityId, chatId: -9082n, actorPersonId: null }, { isPosting: true });
            const rows = yield* Effect.all([here, there, person].map(id => actionRow(id)));
            const [second] = yield* db.select().from(telegramChat).where(eq(telegramChat.chatId, -9082n));

            expect(second?.isPosting).toBe(true);
            expect(rows.map(row => row?.status)).toEqual(['expired', 'proposed', 'proposed']);
        })
    );
});

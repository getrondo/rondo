import { randomUUID } from 'node:crypto';

import { expect, layer } from '@effect/vitest';
import { isNumber } from '@rnw-community/shared';
import { testId } from '@rondo/contracts/testing';
import { DbService, pendingAction, person, telegramPoll } from '@rondo/db';
import { refusal, makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { ChatService } from '../../src/chat/service/chat.service.ts';
import { ProposalService, DecisionService, AccessService, GroupSettingsService } from '../../src/index.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { NoticeService } from '../../src/schedule/service/notice.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { CoreTestLayer, linkGroup, proposeAs, seedCommunity, seedConfig } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';
import { answerAs } from '../@generic/util/answer-as.util.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';

import type { ApprovalType } from '../../src/chat/type/approval.type.ts';

const afterKickoffAt = new Date('2026-12-04T19:00:00Z');
const text = { _tag: 'text', html: 'hello', hasLinkPreview: false } as const;
const contents = [
    text,
    { _tag: 'edit', messageId: 1, html: 'hello' },
    { _tag: 'forward', fromChatId: 42n, messageId: 1, sessionId: testId.session(randomUUID()) },
    { _tag: 'pin', messageId: 1 },
    { _tag: 'stop_poll', messageId: 1 },
    {
        _tag: 'poll',
        poll: { question: 'q', answers: ['a', 'b'], place: null, route: null, description: null, descriptionText: null },
        sessionId: testId.session(randomUUID())
    }
] as const;

const write = Effect.fn('test.write')(function* (
    target: number | { readonly chatId: bigint; readonly topicId: number },
    approval: ApprovalType | null,
    content: (typeof contents)[number] = text
) {
    const chatService = yield* ChatService;
    return yield* chatService
        .write({ target: isNumber(target) ? { chatId: BigInt(target), topicId: null } : target, approval, content })
        .pipe(
            Effect.as('sent'),
            Effect.catchTag('ActionFailedError', ({ failure }) => Effect.succeed(failure.code))
        );
});

const gameOf = (communityId: Parameters<typeof proposeAs>[0], localDate: string) =>
    Effect.gen(function* () {
        const sessionService = yield* SessionService;
        return yield* sessionService.create({
            communityId,
            timezone: 'Europe/Vienna',
            localDate,
            localTime: '19:00',
            venueId: null,
            capacityMax: 10,
            title: null,
            actorPersonId: null
        });
    });

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const sentTo = (chatId: number) => recorder.calls.filter(call => call.payload.chat_id === chatId);

    return { recorder, sentTo };
});

layer(CoreTestLayer, { timeout: 60_000 })('every write to a group', it => {
    it.effect('is refused unless the group is linked, switched on and the approver allowed it', () =>
        record(function* ({ sentTo }) {
            const { communityId } = yield* seedCommunity(seedConfig('gate-fc'));
            const foreign = yield* seedCommunity(seedConfig('gate-foreign-fc'));
            yield* linkGroup(communityId, { chatId: -8801, isPosting: false, isMentioning: false });
            const unlinked = yield* Effect.all(
                Array.from(contents, content => write(-8800, ownerApproval, content)),
                { concurrency: 1 }
            );
            const off = yield* Effect.all(
                Array.from(contents, content => write(-8801, ownerApproval, content)),
                { concurrency: 1 }
            );
            yield* linkGroup(communityId, { chatId: -8801, isMentioning: false, topicId: 5 });
            const nobody = yield* Effect.all(
                Array.from(contents, content => write(-8801, null, content)),
                { concurrency: 1 }
            );
            const stranger = yield* Effect.all(
                Array.from(contents, content => write(-8801, { _tag: 'approver', tgUserId: 7n }, content)),
                { concurrency: 1 }
            );
            const switches = yield* Effect.all(
                Array.from(contents, content => write(-8801, { _tag: 'mention' }, content)),
                { concurrency: 1 }
            );
            const early = sentTo(-8800).length + sentTo(-8801).length;
            const topic = yield* write(-8801, ownerApproval, text);
            const approved = yield* Effect.all(
                Array.from(contents, content => write({ chatId: -8801n, topicId: 5 }, ownerApproval, content)),
                { concurrency: 1 }
            );
            yield* linkGroup(foreign.communityId, { chatId: -8802 }, 4242);
            const elsewhere = yield* write(-8802, ownerApproval);
            const privately = yield* write(42, null);

            expect(new Set([...unlinked, ...off])).toEqual(new Set(['group_off']));
            expect(new Set([...nobody, ...stranger, ...switches])).toEqual(new Set(['not_approved']));
            expect(early).toBe(0);
            expect(topic).toBe('preview_changed');
            expect(new Set(approved)).toEqual(new Set(['sent']));
            expect(elsewhere).toBe('not_approved');
            expect(privately).toBe('sent');
        })
    );

    it.effect('needs an approver who is still an admin and was not erased', () =>
        record(function* () {
            const accessService = yield* AccessService;
            const groupSettingsService = yield* GroupSettingsService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('gate-approver-fc'));
            yield* linkGroup(communityId, { chatId: -8811 }, 8811);
            const approval = { _tag: 'approver', tgUserId: 8811n } as const;
            const notAdmin = yield* write(-8811, approval);
            const personId = yield* telegramAccountService.upsert({ id: 8811n, firstName: 'Approver' });
            yield* accessService.grant({ communityId, personId, grantedBy: null });
            const admin = yield* write(-8811, approval);
            const anonymizedAt = yield* DateTime.nowAsDate;
            yield* db.update(person).set({ anonymizedAt }).where(eq(person.id, personId));
            const erased = yield* write(-8811, approval);

            expect([notAdmin, admin, erased]).toEqual(['not_approved', 'sent', 'not_approved']);
            const approver = yield* groupSettingsService.approverOf(communityId);
            expect(Option.isNone(approver)).toBe(true);
        })
    );

    it.effect('reports both deliveries when the second of three notice lookups fails', () =>
        record(function* ({ recorder }) {
            const noticeService = yield* NoticeService;

            const { communityId } = yield* seedCommunity(seedConfig('gate-lookup'));
            yield* linkGroup(communityId, { chatId: -8891, title: 'First' });
            yield* linkGroup(communityId, { chatId: -8893, title: 'Third', purpose: 'other' });
            const outsideBigint = -(2n ** 70n);
            const targets = [-8891n, outsideBigint, -8893n].map(chatId => ({ chatId, topicId: null }));
            const before = recorder.calls.length;
            const failure = yield* Effect.flip(noticeService.deliver({ targets, approval: ownerApproval, html: 'Notice', locale: 'uk' }));

            expect(failure).toMatchObject({ failure: { code: 'notice_missed', chats: '❓', sent: '«First», «Third»' } });
            expect(recorder.calls.slice(before).map(call => call.payload.chat_id)).toEqual([-8891, -8893]);
        })
    );

    it.effect('sends exactly the approved notice once to each destination and names the ones it missed', () =>
        record(function* ({ recorder }) {
            const decisionService = yield* DecisionService;

            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('gate-notice-fc'));
            yield* linkGroup(communityId, { chatId: -8821, title: 'First' });
            yield* linkGroup(communityId, { chatId: -8822, title: 'Second', purpose: 'other' });
            const sessionId = yield* gameOf(communityId, '2026-12-04');
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId });
            yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: '-8822' });
            const actionId = yield* proposeAs(communityId, 42n, { _tag: 'update_session', sessionId, localTime: '20:00', notify: true });
            const [proposed] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden: bot was kicked', { error_code: 403 }));
            const refused = yield* confirmAsOwner(communityId, { _tag: 'update_session', sessionId, localTime: '19:30', notify: true });
            recorder.failures.delete('sendMessage');
            const before = recorder.calls.length;
            const stale = yield* decisionService.decide({
                actionId,
                tgUserId: 42n,
                confirm: true,
                context: id =>
                    Effect.succeed({
                        communityId: id,
                        timezone: 'Europe/Vienna',
                        group: Option.none(),
                        groupLocale: 'uk',
                        actorPersonId: null
                    })
            });
            const afterStale = recorder.calls.length;
            const done = yield* confirmAsOwner(communityId, { _tag: 'update_session', sessionId, localTime: '20:30', notify: true });
            const notices = recorder.calls.slice(before).filter(call => call.method === 'sendMessage');
            expect(proposed?.summary).toContain('🕐 Час: 19:00 → 20:00');
            expect(refused).toMatchObject({ _tag: 'failed', failure: { code: 'notice_missed', chats: '«First», «Second»', sent: '—' } });
            expect(stale).toMatchObject({ _tag: 'failed', failure: { code: 'preview_changed' } });
            expect(afterStale).toBe(before);
            expect(done._tag).toBe('done');
            expect(notices.map(call => call.payload.chat_id)).toEqual([-8821, -8822]);
            expect(new Set(notices.map(call => call.payload.text)).size).toBe(1);
        })
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('a request to the approver', it => {
    it.effect('passes a group action to the approver, who alone decides it, and two for one game post one poll', () =>
        record(function* ({ sentTo }) {
            const proposalService = yield* ProposalService;

            const accessService = yield* AccessService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('request-fc'));
            yield* linkGroup(communityId, { chatId: -8831 });
            const personId = yield* telegramAccountService.upsert({ id: 8831n, firstName: 'Helper' });
            yield* accessService.grant({ communityId, personId, grantedBy: null });
            const sessionId = yield* gameOf(communityId, '2026-12-04');
            const first = yield* proposeAs(communityId, 8831n, { _tag: 'announce_session', sessionId });
            const second = yield* proposeAs(communityId, 8831n, { _tag: 'announce_session', sessionId });
            const awaiting = yield* answerAs(first, 8831n);
            const again = yield* answerAs(first, 8831n);
            const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, first));
            const sentEarly = sentTo(-8831).length;
            yield* answerAs(second, 8831n);
            const done = yield* answerAs(first, 42n);
            const twice = yield* answerAs(first, 42n);
            const other = yield* answerAs(second, 42n);
            const late = yield* proposalService.propose({
                communityId,
                tgUserId: 8831n,
                action: { _tag: 'delete_session', sessionId },
                summary: 'late'
            });
            yield* answerAs(late, 8831n);
            const expired = yield* answerAs(late, 42n, { now: afterKickoffAt });

            expect(awaiting).toMatchObject({ _tag: 'awaiting', request: { groups: ['Main'], requestedBy: 8831n } });
            expect(again._tag).toBe('missing');
            expect(row).toMatchObject({ requestedByTgUserId: 8831n, approverTgUserId: 42n, status: 'proposed' });
            expect(row?.expiresAt.toISOString()).toBe('2026-12-04T18:00:00.000Z');
            expect(sentEarly).toBe(0);
            expect(done).toMatchObject({ _tag: 'done', requestedBy: 8831n });
            expect(twice._tag).toBe('missing');
            expect(other).toMatchObject({ _tag: 'failed', failure: { code: 'poll_open' } });
            expect(expired._tag).toBe('expired');
            expect(sentTo(-8831).filter(call => call.method === 'sendPoll')).toHaveLength(1);
            const storedPolls = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));
            expect(storedPolls).toHaveLength(1);
        })
    );
});

import { expect, layer } from '@effect/vitest';
import { CancelReasonEnum, ChatPurposeEnum, LocaleEnum } from '@rondo/contracts';
import { DbService, session } from '@rondo/db';
import { refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { ActionSummaryService } from '../../src/action/service/action-summary.service.ts';
import { ChatService } from '../../src/chat/service/chat.service.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig, proposeAs } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';
import { actionRow } from '../@generic/util/action-row.util.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';
import { helpedGroup } from '../@generic/util/helped-group.util.ts';
import { helped } from '../@generic/util/helped.util.ts';

const beforeEpoch = new Date(-1);

layer(CoreTestLayer, { timeout: 60_000 })('a group write in progress', it => {
    it.effect('opens a switched off group for the closing of the shown poll only', () =>
        helpedGroup(function* () {
            const actionSummaryService = yield* ActionSummaryService;

            const chatService = yield* ChatService;

            const { communityId, sessionId } = yield* helped('terms-own', -9271, 9271);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9271' });
            const quiet = yield* actionSummaryService.describe({ _tag: 'delete_session', sessionId }, LocaleEnum.UK, communityId);
            yield* linkGroup(communityId, { chatId: -9271, isPosting: false });
            const closed = { _tag: 'cancel_session', sessionId, reason: CancelReasonEnum.WEATHER, notify: false } as const;
            const row = yield* proposeAs(communityId, 42n, closed).pipe(Effect.flatMap(actionId => actionRow(actionId)));
            const target = { chatId: -9271n, topicId: null };
            const approval = { ...ownerApproval, isClosure: true, closes: { pollIds: ['x'], chatIds: ['-9271'] } };
            const text = { _tag: 'text', html: 'x', hasLinkPreview: false } as const;
            const refusals = yield* Effect.all(
                [
                    chatService.write({ target, approval, content: text }).pipe(Effect.flip),
                    chatService.write({ target, approval, content: { _tag: 'pin', messageId: 1 } }).pipe(Effect.flip),
                    chatService
                        .write({ target, approval: { ...approval, tgUserId: 9271n }, content: { _tag: 'stop_poll', messageId: 1 } })
                        .pipe(Effect.flip)
                ],
                { concurrency: 1 }
            );

            expect(refusals).toMatchObject([
                { failure: { code: 'group_off' } },
                { failure: { code: 'group_off' } },
                { failure: { code: 'not_approved' } }
            ]);
            expect(quiet).not.toMatch(/опитування/iu);
            expect(row?.summary).toContain('Опитування лишиться відкритим: «Main»');
        })
    );

    it.effect('are its deadline and the kick-off of now, also after a rate limit', () =>
        helpedGroup(function* ({ recorder, untilSent, sentTo }) {
            const chatService = yield* ChatService;
            const db = yield* DbService;
            const { sessionId } = yield* helped('terms-late', -9231, 9231);
            const target = { chatId: -9231n, topicId: null };
            const forward = { _tag: 'forward', fromChatId: 42n, messageId: 1, sessionId } as const;
            const late = yield* chatService
                .write({
                    target,
                    approval: { ...ownerApproval, expiresAt: beforeEpoch },
                    content: { _tag: 'text', html: 'x', hasLinkPreview: false }
                })
                .pipe(Effect.flip);
            recorder.failures.set(
                'forwardMessage',
                refusal('forwardMessage', 'Too Many Requests: retry after 2', { error_code: 429, parameters: { retry_after: 2 } })
            );
            const write = chatService.write({ target, approval: ownerApproval, content: forward }).pipe(Effect.flip);
            const start = Effect.gen(function* () {
                yield* untilSent(-9231, 'forwardMessage');
                recorder.failures.delete('forwardMessage');
                yield* db.update(session).set({ startsAt: beforeEpoch }).where(eq(session.id, sessionId));
                yield* TestClock.adjust('3 seconds');
            });
            const [started] = yield* Effect.all([write, start], { concurrency: 'unbounded' });
            const poll = { question: 'q', answers: ['a', 'b'], place: null, route: null, description: null, descriptionText: null };
            const asked = yield* chatService
                .write({ target, approval: ownerApproval, content: { _tag: 'poll', poll, sessionId } })
                .pipe(Effect.flip);

            expect(late).toMatchObject({ failure: { code: 'not_approved' } });
            expect(started).toMatchObject({ failure: { code: 'time_passed' } });
            expect(asked).toMatchObject({ failure: { code: 'time_passed' } });
            expect(sentTo(-9231, 'forwardMessage')).toBe(1);
        })
    );

    it.effect('stops when the group is switched off while a rate limit is waited out', () =>
        helpedGroup(function* ({ recorder, untilSent, sentTo }) {
            const chatService = yield* ChatService;

            const { communityId } = yield* seedCommunity(seedConfig('guard-wait'));
            yield* linkGroup(communityId, { chatId: -9051 });
            recorder.failures.set(
                'sendMessage',
                refusal('sendMessage', 'Too Many Requests: retry after 2', { error_code: 429, parameters: { retry_after: 2 } })
            );
            const write = chatService
                .write({
                    target: { chatId: -9051n, topicId: null },
                    approval: ownerApproval,
                    content: { _tag: 'text', html: 'x', hasLinkPreview: false }
                })
                .pipe(Effect.flip);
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
            yield* linkGroup(communityId, { chatId: -9062, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId });
            const other = yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: '-9062', pollId: 'another' });

            expect(other).toMatchObject({ failure: { code: 'preview_changed' } });
            expect(sentTo(-9062, 'forwardMessage')).toBe(0);
        })
    );
});

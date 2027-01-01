import { layer, expect } from '@effect/vitest';
import { SignupStatusEnum, LocaleEnum, CancelReasonEnum } from '@rondo/contracts';
import { plainText, NoticePreviewService, ProposalService } from '@rondo/core';
import { DbService, person, signup, telegramAccount, venue } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';

import { PrivateChatService } from '../../src/@generic/service/private-chat.service.ts';
import { ApprovalService } from '../../src/approval/service/approval.service.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';

const quoted = (text: string) => /<blockquote>([\s\S]*)<\/blockquote>/u.exec(text)?.[1] ?? '';

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const groupPosts = (chatId: number) => recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === chatId);

    return { recorder, groupPosts };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('card notices after the council', it => {
    it.effect('previews and sends the same complete mentions and count for a long roster', () =>
        record(function* ({ recorder, groupPosts }) {
            const db = yield* DbService;
            const { admin, sessionId, chatId } = yield* listGame(recorder, 2502, 48);
            const players = yield* db
                .insert(person)
                .values(
                    Array.from({ length: 48 }, (_, index) => ({
                        displayName: `${index} & <⚽> ${'x'.repeat(92)}`
                    }))
                )
                .returning();
            yield* db.insert(telegramAccount).values(
                players.map((row, index) => ({
                    tgUserId: BigInt(9_260_000 + index),
                    firstName: row.displayName,
                    personId: row.id
                }))
            );
            yield* db.insert(signup).values(players.map(row => ({ sessionId, personId: row.id, status: SignupStatusEnum.IN })));
            yield* admin.tap('🕖 Час');
            yield* admin.type('20:15');
            const preview = admin.screen().text;
            const html = quoted(preview);
            const links = html.match(/<a href="tg:\/\/user\?id=\d+">[^<]+<\/a>/gu) ?? [];
            expect(links.length).toBeGreaterThan(0);
            expect(links.length).toBeLessThan(48);
            expect(html.match(/<a /gu)).toHaveLength(links.length);
            expect(html).toContain(`+${48 - links.length}`);
            expect(html).toContain('&amp; &lt;⚽&gt;');
            expect(plainText(preview).length).toBeLessThanOrEqual(4096);
            yield* admin.tap('✅ Змінити й написати в «Games»');
            expect(groupPosts(chatId).at(-1)?.payload.text).toBe(html);
        })
    );

    it.effect('keeps the complete long cancellation in delegated and direct proposals', () =>
        record(function* ({ recorder, groupPosts }) {
            const approval = yield* ApprovalService;
            const privateChat = yield* PrivateChatService;
            const previews = yield* NoticePreviewService;
            const proposals = yield* ProposalService;
            const { communityId, sessionId, admin } = yield* listGame(recorder, 2503, 48);
            const db = yield* DbService;
            const context = yield* approval.actionContextFor(communityId, 2503n);
            const cancel = { _tag: 'cancel_session', sessionId, reason: CancelReasonEnum.WEATHER, notify: true } as const;
            const base = yield* previews.noticeOf(cancel, context);
            const roster = Array.from({ length: 30 }, (_, index) => `${index} ${'x'.repeat(96)}`).join(', ');
            const html = `${base.html}\n${roster}, +18`;
            const action = { ...cancel, preview: { ...base, html } };
            const summary = `Cancel · ${'venue '.repeat(190)} closes in Games\n\n${plainText(html)}`;
            const actionId = yield* proposals.propose({ communityId, tgUserId: 2503n, action, summary });
            const locale = LocaleEnum.EN;
            yield* approval.sendRequest({
                actionId,
                action,
                summary,
                requestedBy: 2503n,
                groups: Array.from({ length: 10 }, () => 'Games'.repeat(20)),
                approver: { tgUserId: 2504n, locale, name: 'Approver' }
            });
            yield* privateChat.sendProposal(2503, locale, { actionId, summary });
            const delegated = plainText(String(groupPosts(2504).at(-1)?.payload.text));
            const direct = String(groupPosts(2503).at(-1)?.payload.text);
            for (const shown of [delegated, direct]) {
                expect(shown.length).toBeLessThanOrEqual(4096);
                expect(shown).toContain(plainText(html));
            }
            yield* db
                .update(venue)
                .set({ name: 'Very long venue '.repeat(88) })
                .where(and(eq(venue.communityId, communityId), eq(venue.name, 'North Arena')));
            yield* admin.press(`act:${actionId}:y`);
            const receipt = admin.screen();
            expect(receipt.text.length).toBeLessThanOrEqual(4096);
            expect(receipt.text).toContain(plainText(html));
            expect(receipt.text).toContain('⚠️');
            expect(receipt.buttons).toEqual([]);
        })
    );

    it.effect('sends exactly the previewed notice and shows a fresh preview when it changed before ✅', () =>
        record(function* ({ recorder, groupPosts }) {
            yield* seasonFixture.seedSeason('r3-notice', { groupChatId: -25_001, adminId: 2501 });
            const admin = conversation(recorder, adminNumbered(2501));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* admin.tap('🕖 Час');
            yield* admin.type('20:15');
            const first = admin.screen();
            yield* deliver({
                poll_answer: {
                    poll_id: recorded.lastPollId(recorder, -25_001),
                    user: { id: 9_250_001, is_bot: false, first_name: 'Late Voter' },
                    option_ids: [0],
                    option_persistent_ids: []
                }
            });
            const before = groupPosts(-25_001).length;
            yield* admin.tapOn(first, '✅ Змінити й написати в «Games»');
            const fresh = admin.screen();
            const afterStale = groupPosts(-25_001).length;
            yield* admin.tap('✅ Змінити й написати в «Games»');
            const sent = groupPosts(-25_001).slice(before);

            expect(afterStale).toBe(before);
            expect(fresh.text.split('\n')[0]).toBe('⚠️ Дані змінилися, нічого не надіслано. Переглянь ще раз і натисни ✅.');
            expect(quoted(fresh.text)).toContain('Late Voter');
            expect(quoted(first.text)).not.toContain('Late Voter');
            expect(sent).toHaveLength(1);
            expect(String(sent[0]?.payload.text)).toBe(quoted(fresh.text));
        })
    );
});

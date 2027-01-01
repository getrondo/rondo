import { layer, expect } from '@effect/vitest';
import { ChatPurposeEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { linkGroup } from '@rondo/core/testing';
import { DbService, session, messageRef, telegramChat, pollForward, telegramPoll, MessagePurposeEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq, and, inArray } from 'drizzle-orm';

import { groupFixture } from '../@generic/constant/group-fixture.constant.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';

const forwardedPoll = ({
    chatId,
    fromId,
    pollId,
    question
}: {
    readonly chatId: number;
    readonly fromId: number;
    readonly pollId: string;
    readonly question: string;
}) =>
    deliver({
        message: {
            message_id: 700 + fromId,
            date: 1_795_680_000,
            chat: { id: chatId, type: 'supergroup', title: 'Copies' },
            from: { id: fromId, is_bot: false, first_name: `Admin ${fromId}` },
            poll: groupFixture.groupPoll(pollId, question, ['Граю', 'Не граю'])
        }
    });

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('copies of bot polls after the council', it => {
    it.effect('records a copy of a bot poll on its game and never reads it as an organizer poll', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r3-copy', { groupChatId: null, adminId: 2601 });
            const admin = conversation(recorder, adminNumbered(2601));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати опитування мені');
            const pollId = recorded.lastPollId(recorder, 2601);
            const question = String(recorder.calls.findLast(call => call.method === 'sendPoll')?.payload.question);
            yield* linkGroup(communityId, { chatId: -26_001, title: 'Copies', purpose: ChatPurposeEnum.OTHER });
            const foreign = yield* seasonFixture.seedSeason('r3-copy-foreign', { groupChatId: -26_002, adminId: 2602 });
            const gamesBefore = yield* db.select().from(session);
            yield* forwardedPoll({ chatId: -26_001, fromId: 2601, pollId, question });
            yield* forwardedPoll({ chatId: -26_002, fromId: 2602, pollId, question });
            const gamesAfter = yield* db.select().from(session);
            const copies = yield* db
                .select()
                .from(messageRef)
                .where(eq(messageRef.messageId, 700 + 2601));
            const foreignCopies = yield* db
                .select()
                .from(messageRef)
                .where(eq(messageRef.messageId, 700 + 2602));
            const foreignGames = gamesAfter.filter(game => game.communityId === foreign.communityId);

            expect(gamesAfter).toHaveLength(gamesBefore.length);
            expect(copies.map(copy => copy.chatId)).toEqual([-26_001n]);
            expect(foreignCopies).toEqual([]);
            expect(foreignGames.filter(game => game.localDate === '2026-11-27')).toEqual([]);
        })
    );

    it.effect('moves the link of a group that became a supergroup and keeps its topic', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r3-migrate', { groupChatId: null, adminId: 2603 });
            yield* linkGroup(communityId, { chatId: -26_003, title: 'Old group', topicId: 7 });
            yield* deliver({
                message: {
                    message_id: 1,
                    date: 1_795_680_000,
                    chat: { id: -26_003, type: 'group', title: 'Old group' },
                    from: { id: 2603, is_bot: false, first_name: 'Admin 2603' },
                    migrate_to_chat_id: -1_000_026_003
                }
            });
            const chats = yield* db.select().from(telegramChat).where(eq(telegramChat.communityId, communityId));

            expect(chats.map(chat => ({ chatId: chat.chatId, topicId: chat.topicId, kind: chat.kind }))).toEqual([
                { chatId: -1_000_026_003n, topicId: 7, kind: 'supergroup' }
            ]);
        })
    );

    it.effect('moves the polls, copies and forward claims of a group that became a supergroup in one go', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            yield* seasonFixture.seedSeason('r4-migrate-refs', { groupChatId: -26_004, adminId: 2604 });
            const admin = conversation(recorder, adminNumbered(2604));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const pollId = recorded.lastPollId(recorder, -26_004);
            yield* db.insert(pollForward).values({ pollId, chatId: -26_004n, messageId: 9 });
            yield* deliver({
                message: {
                    message_id: 2,
                    date: 1_795_680_000,
                    chat: { id: -26_004, type: 'group', title: 'Games' },
                    from: { id: 2604, is_bot: false, first_name: 'Admin 2604' },
                    migrate_to_chat_id: -1_000_026_004
                }
            });
            const [poll] = yield* db.select().from(telegramPoll).where(eq(telegramPoll.pollId, pollId));
            const refs = yield* db.select().from(messageRef).where(eq(messageRef.chatId, -26_004n));
            const moved = yield* db.select().from(messageRef).where(eq(messageRef.chatId, -1_000_026_004n));
            const [claim] = yield* db.select().from(pollForward).where(eq(pollForward.pollId, pollId));

            expect(poll?.chatId).toBe(-1_000_026_004n);
            expect(refs).toEqual([]);
            expect(moved).toHaveLength(2);
            expect(claim?.chatId).toBe(-1_000_026_004n);
        })
    );

    it.effect('moves a supergroup even when the new chat already holds the same message or an older claim', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r5-migrate-conflict', { groupChatId: -26_005, adminId: 2605 });
            const admin = conversation(recorder, adminNumbered(2605));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const pollId = recorded.lastPollId(recorder, -26_005);
            const [ref] = yield* db.select().from(messageRef).where(eq(messageRef.chatId, -26_005n));
            const moved = -1_000_026_005n;
            yield* db.insert(messageRef).values({
                chatId: moved,
                messageId: ref?.messageId ?? 0,
                purpose: MessagePurposeEnum.LINEUP,
                entityType: 'session',
                entityId: requiredId(ref?.entityId)
            });
            yield* db.insert(pollForward).values([
                { pollId, chatId: -26_005n, messageId: 11, claimedAt: new Date('2026-11-26T09:05:00Z') },
                { pollId, chatId: moved, messageId: null, claimedAt: new Date('2026-11-26T09:01:00Z') }
            ]);
            yield* deliver({
                message: {
                    message_id: 3,
                    date: 1_795_680_000,
                    chat: { id: -26_005, type: 'group', title: 'Games' },
                    from: { id: 2605, is_bot: false, first_name: 'Admin 2605' },
                    migrate_to_chat_id: Number(moved)
                }
            });
            const [chat] = yield* db.select().from(telegramChat).where(eq(telegramChat.communityId, communityId));
            const refs = yield* db
                .select()
                .from(messageRef)
                .where(and(inArray(messageRef.chatId, [-26_005n, moved]), eq(messageRef.messageId, ref?.messageId ?? 0)));
            const claims = yield* db.select().from(pollForward).where(eq(pollForward.pollId, pollId));

            expect(chat?.chatId).toBe(moved);
            expect(refs.map(row => [row.chatId, row.purpose])).toEqual([[moved, 'lineup']]);
            expect(claims.map(row => [row.chatId, row.messageId])).toEqual([[moved, 11]]);
        })
    );
});

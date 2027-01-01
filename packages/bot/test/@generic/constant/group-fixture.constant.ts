import { type CommunityIdType, ChatPurposeEnum } from '@rondo/contracts';
import { AccessService, GroupSettingsService, TelegramAccountService } from '@rondo/core';
import { DbService, telegramChat } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { handleUpdate } from '../../../src/update/handler/handle-update.handler.ts';

import type { KnownChatType } from '../type/known-chat.type.ts';

const groupOf = (id: number, title = 'Games') => ({ id, type: 'supergroup' as const, title });

const knownChat = (chatId: number, change: Partial<KnownChatType> = {}): KnownChatType => ({
    chatId,
    title: 'Games',
    purpose: ChatPurposeEnum.MAIN,
    weekdays: ['fri'],
    ...change
});

// The organizer opened the bot before, so they can be asked
const seedGroups = Effect.fn('test.seedGroups')(function* (
    community: { readonly communityId: CommunityIdType; readonly slug: string },
    approverId: number,
    chats: readonly KnownChatType[]
) {
    const accessService = yield* AccessService;
    const groupSettingsService = yield* GroupSettingsService;

    const telegramAccountService = yield* TelegramAccountService;

    const personId = yield* telegramAccountService.upsert({ id: BigInt(approverId), firstName: `Admin ${approverId}`, languageCode: 'uk' });
    yield* accessService.grant({ communityId: community.communityId, personId, grantedBy: null });
    yield* telegramAccountService.ensureMembership(community.communityId, personId);
    yield* groupSettingsService.load({ slug: community.slug, approverTgUserId: approverId, chats });
});

const bot = { id: 0, is_bot: true as const, first_name: 'Rondo', username: 'rondo_bot' };

let updateId = 700_000;

type Status = 'member' | 'administrator' | 'left' | 'kicked' | 'restricted';

const botIs = ({
    chatId,
    from,
    to,
    rights = {}
}: {
    readonly chatId: number;
    readonly from: Status;
    readonly to: Status;
    readonly rights?: Readonly<Record<string, boolean | string>>;
}) => {
    updateId += 1;

    return handleUpdate({
        update_id: updateId,
        my_chat_member: {
            chat: groupOf(chatId, String(rights.title ?? 'Games')),
            from: { id: 5, is_bot: false, first_name: 'Adder' },
            date: 0,
            old_chat_member: { status: from, user: bot },
            new_chat_member: { status: to, user: bot, ...rights }
        }
    });
};

const chatRow = Effect.fn('test.chatRow')(function* (chatId: number) {
    const db = yield* DbService;
    const [row] = yield* db
        .select()
        .from(telegramChat)
        .where(eq(telegramChat.chatId, BigInt(chatId)));

    return row;
});

const groupPoll = (id: string, question: string, answers: readonly string[]) => ({
    id,
    question,
    options: answers.map(text => ({ text, voter_count: 0, persistent_id: text })),
    total_voter_count: 0,
    is_closed: false,
    is_anonymous: false,
    type: 'regular' as const,
    allows_multiple_answers: false,
    allows_revoting: true,
    members_only: false
});

export const groupFixture = { groupOf, knownChat, seedGroups, botIs, chatRow, groupPoll };

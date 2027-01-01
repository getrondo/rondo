import { isDefined } from '@rnw-community/shared';
import { community, DbService, telegramChat, ChatKindEnum } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { TelegramAccountService } from '../../person/service/telegram-account.service.ts';

import type { CommunityIdType, ChatPurposeEnum } from '@rondo/contracts';

interface LinkedGroup {
    readonly chatId: number;
    readonly title?: string;
    readonly topicId?: number | null;
    readonly purpose?: ChatPurposeEnum.MAIN | ChatPurposeEnum.OTHER;
    readonly isPosting?: boolean;
    readonly isMentioning?: boolean;
}

const setApprover = Effect.fn('Testing.setApprover')(function* (communityId: CommunityIdType, tgUserId: bigint) {
    const telegramAccountService = yield* TelegramAccountService;

    const db = yield* DbService;
    const known = yield* telegramAccountService.personIdOf(tgUserId);

    if (!isDefined(known)) {
        yield* telegramAccountService.upsert({ id: tgUserId, firstName: 'Owner' });
    }

    yield* db.update(community).set({ approverTgUserId: tgUserId }).where(eq(community.id, communityId));
});

// A group the approver has linked and switched on
export const linkGroup = Effect.fn('Testing.linkGroup')(function* (
    communityId: CommunityIdType,
    { chatId, ...group }: LinkedGroup,
    approver?: number
) {
    const db = yield* DbService;
    const state = { communityId, title: 'Main', topicId: null, isPosting: true, isMentioning: true, ...group };
    const [home] = yield* db.select({ approver: community.approverTgUserId }).from(community).where(eq(community.id, communityId));

    if (isDefined(approver) || !isDefined(home?.approver)) {
        yield* setApprover(communityId, BigInt(approver ?? 42));
    }

    yield* db
        .insert(telegramChat)
        .values({ chatId: BigInt(chatId), kind: ChatKindEnum.SUPERGROUP, ...state })
        .onConflictDoUpdate({ target: telegramChat.chatId, set: state });
});

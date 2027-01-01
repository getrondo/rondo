import { ChatPurposeEnum, MembershipStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { DbService, messageRef, signup, MessagePurposeEnum } from '@rondo/db';
import * as Effect from 'effect/Effect';

import { TelegramAccountService } from '../../../src/person/service/telegram-account.service.ts';
import { TeamDraftService } from '../../../src/team/service/team-draft.service.ts';
import { linkGroup, seedGame } from '../../../src/testing.ts';

export const twoGroupGame = Effect.fn('test.twoGroupGame')(function* (slug: string, chats: readonly [number, number], base: number) {
    const teamDraftService = yield* TeamDraftService;
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const { communityId, sessionId } = yield* seedGame(slug);

    for (const [index, chatId] of chats.entries()) {
        yield* linkGroup(communityId, {
            chatId,
            title: `Group ${index + 1}`,
            purpose: index === 0 ? ChatPurposeEnum.MAIN : ChatPurposeEnum.OTHER
        });
        yield* db.insert(messageRef).values({
            chatId: BigInt(chatId),
            messageId: index + 1,
            purpose: MessagePurposeEnum.POLL,
            entityType: 'session',
            entityId: sessionId
        });
    }

    for (let index = 0; index < 8; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            communityId,
            { id: BigInt(base + index), firstName: `Player${index}` },
            MembershipStatusEnum.ACTIVE
        );
        yield* db.insert(signup).values({ sessionId, personId, status: SignupStatusEnum.IN });
    }

    yield* teamDraftService.open(communityId, sessionId, null);

    return { communityId, sessionId };
});

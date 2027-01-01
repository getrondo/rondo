import { expect, layer } from '@effect/vitest';
import { ChatPurposeEnum, MembershipStatusEnum } from '@rondo/contracts';
import { DbService, community, membership, telegramChat } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { AccessService } from '../../src/community/service/access.service.ts';
import { CommunityService } from '../../src/community/service/community.service.ts';
import { GroupSettingsService } from '../../src/community/service/group-settings.service.ts';
import { GroupService } from '../../src/group/service/group.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer, seedCommunity, seedConfig } from '../../src/testing.ts';

layer(CoreTestLayer, { timeout: 60_000 })('settings of the groups', it => {
    it.effect('are loaded by the owner, link one group without touching the other and name one main group', () =>
        Effect.gen(function* () {
            const groupService = yield* GroupService;

            const accessService = yield* AccessService;
            const groupSettingsService = yield* GroupSettingsService;
            const communityService = yield* CommunityService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const slug = 'settings-fc';
            const { communityId } = yield* seedCommunity(seedConfig(slug));
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 8841n, firstName: 'Approver' },
                MembershipStatusEnum.ACTIVE
            );
            yield* accessService.grant({ communityId, personId, grantedBy: null });
            yield* telegramAccountService.upsert({ id: 8842n, firstName: 'Stranger' });
            const chats = [
                { chatId: -8841, title: 'Main', purpose: ChatPurposeEnum.MAIN as const, weekdays: ['mon' as const] },
                { chatId: -8842, title: 'Second', purpose: ChatPurposeEnum.OTHER as const, weekdays: ['wed' as const], topicId: 3 }
            ];
            const foreign = yield* groupSettingsService.load({ slug, approverTgUserId: 8842, chats }).pipe(Effect.flip);
            yield* groupSettingsService.load({ slug, approverTgUserId: 8841, chats });
            const link = (chatId: bigint) =>
                groupService.link({ communityId, chatId, title: `Real ${chatId}`, type: 'supergroup', actorPersonId: null });
            const unknown = yield* link(-8849n).pipe(Effect.flip);
            yield* link(-8842n);
            const [notLive] = yield* db.select({ since: community.liveSince }).from(community).where(eq(community.id, communityId));
            const withoutMain = yield* communityService.mainGroupOf(communityId);
            yield* link(-8841n);
            yield* groupService.setSwitch({ communityId, chatId: -8841n, actorPersonId: null }, { isPosting: true });
            const both = yield* communityService.linkedChatsOf(communityId);
            yield* groupService.unlink({ communityId, chatId: -8841n, actorPersonId: null });
            const left = yield* communityService.linkedChatsOf(communityId);
            yield* groupService.move(-8842n, -88_420n);
            const known = yield* groupSettingsService.knownChatsOf(communityId);
            const [live] = yield* db.select({ since: community.liveSince }).from(community).where(eq(community.id, communityId));

            expect(foreign).toMatchObject({ failure: { code: 'person_not_found' } });
            expect(unknown).toMatchObject({ failure: { code: 'chat_not_linked' } });
            expect(notLive?.since).toBeNull();
            expect(Option.isNone(withoutMain)).toBe(true);
            expect(both.map(chat => [chat.chatId, chat.purpose, chat.topicId, chat.isPosting])).toEqual([
                [-8841n, 'main', null, true],
                [-8842n, 'other', 3, false]
            ]);
            expect(left.map(chat => chat.chatId)).toEqual([-8842n]);
            expect(known.map(chat => chat.chatId)).toEqual([-8841, -88_420]);
            expect(live?.since).toBeInstanceOf(Date);
            const linkedChats = yield* db.select().from(telegramChat).where(eq(telegramChat.chatId, -88_420n));
            expect(linkedChats.length).toBe(1);
            const memberships = yield* db.select().from(membership).where(eq(membership.communityId, communityId));
            expect(memberships.length).toBe(1);
        })
    );
});

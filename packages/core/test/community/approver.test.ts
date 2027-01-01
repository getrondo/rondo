import { expect, layer } from '@effect/vitest';
import { ChatPurposeEnum, MembershipStatusEnum } from '@rondo/contracts';
import { DbService, community, telegramAccount } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { ProposalService } from '../../src/action/service/proposal.service.ts';
import { AccessService } from '../../src/community/service/access.service.ts';
import { GroupSettingsService } from '../../src/community/service/group-settings.service.ts';
import { GroupService } from '../../src/group/service/group.service.ts';
import { PersonMergeService } from '../../src/person/service/person-merge.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig } from '../../src/testing.ts';
import { decidedAt } from '../@generic/constant/decided-at.constant.ts';
import { actionRow } from '../@generic/util/action-row.util.ts';
import { answerAs } from '../@generic/util/answer-as.util.ts';
import { helpedGroup } from '../@generic/util/helped-group.util.ts';
import { helped } from '../@generic/util/helped.util.ts';

const chat = (chatId: number) => ({ chatId, title: 'G', purpose: ChatPurposeEnum.MAIN as const, weekdays: [] });

layer(CoreTestLayer, { timeout: 60_000 })('the approver', it => {
    it.effect('does not describe a failed chat query as an unlinked chat', () =>
        helpedGroup(function* () {
            const groupService = yield* GroupService;

            const { communityId } = yield* seedCommunity(seedConfig('chat-read-error'));
            const link = (chatId: bigint) => groupService.link({ communityId, chatId, actorPersonId: null, title: 'Group', type: 'group' });

            const unlinked = yield* Effect.flip(link(-1201n));
            expect(unlinked).toMatchObject({ failure: { code: 'chat_not_linked' } });
            const failed = yield* Effect.flip(link(2n ** 70n));
            expect(failed._tag).toBe('EffectDrizzleQueryError');
        })
    );

    it.effect('is one account, not its person, and nobody else may merge that person', () =>
        helpedGroup(function* () {
            const accessService = yield* AccessService;
            const groupSettingsService = yield* GroupSettingsService;
            const telegramAccountService = yield* TelegramAccountService;
            const personMergeService = yield* PersonMergeService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('guard-merge'));
            const approver = yield* telegramAccountService.syncMember(
                communityId,
                { id: 9001n, firstName: 'Approver' },
                MembershipStatusEnum.ACTIVE
            );
            const twin = yield* telegramAccountService.syncMember(
                communityId,
                { id: 9002n, firstName: 'Twin' },
                MembershipStatusEnum.ACTIVE
            );
            yield* accessService.grant({ communityId, personId: approver, grantedBy: null });
            yield* groupSettingsService.load({ slug: 'guard-merge', approverTgUserId: 9001, chats: [] });
            const merge = { communityId, fromPersonId: twin, intoPersonId: approver, actorPersonId: null };
            const refused = yield* personMergeService.merge({ ...merge, decidedBy: 9002n }).pipe(Effect.flip);
            yield* personMergeService.merge({ ...merge, decidedBy: 9001n });
            const [account] = yield* db.select().from(telegramAccount).where(eq(telegramAccount.tgUserId, 9002n));

            expect(refused).toMatchObject({ failure: { code: 'approver_merge' } });
            expect(account?.personId).toBe(approver);
            const approved = yield* groupSettingsService.isApproverOf(9001n, communityId);
            expect(approved).toBe(true);
            const rejected = yield* groupSettingsService.isApproverOf(9002n, communityId);
            expect(rejected).toBe(false);
        })
    );

    it.effect('who was replaced can no longer decide what was passed on before', () =>
        helpedGroup(function* ({ sentTo }) {
            const proposalService = yield* ProposalService;

            const groupSettingsService = yield* GroupSettingsService;
            const telegramAccountService = yield* TelegramAccountService;

            const { communityId, sessionId, ask } = yield* helped('guard-replaced', -9011, 9011);
            yield* telegramAccountService.syncMember(communityId, { id: 42n, firstName: 'Owner' }, MembershipStatusEnum.ACTIVE);
            const first = yield* ask({ _tag: 'announce_session', sessionId });
            const second = yield* ask({ _tag: 'announce_session', sessionId });
            yield* answerAs(first, 9011n, { now: decidedAt });
            yield* answerAs(second, 9011n, { now: decidedAt });
            yield* groupSettingsService.load({ slug: 'guard-replaced', approverTgUserId: 9011, chats: [] });
            const row = yield* actionRow(first);
            yield* groupSettingsService.load({ slug: 'guard-replaced', approverTgUserId: 42, chats: [] });
            const back = yield* answerAs(second, 42n, { now: decidedAt });
            const told = yield* proposalService.takeExpired();

            expect(row?.status).toBe('expired');
            expect(back._tag).toBe('expired');
            expect(told.map(({ requestedBy }) => requestedBy)).toEqual([9011n, 9011n]);
            const remaining = yield* proposalService.takeExpired();
            expect(remaining).toEqual([]);
            expect(sentTo(-9011, 'sendPoll')).toBe(0);
        })
    );

    it.effect('is validated before anything is stored, and a chat of another community is refused', () =>
        helpedGroup(function* () {
            const groupService = yield* GroupService;

            const accessService = yield* AccessService;
            const groupSettingsService = yield* GroupSettingsService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('guard-load'));
            const { communityId: foreignId } = yield* seedCommunity(seedConfig('guard-load-other'));
            const own = yield* telegramAccountService.syncMember(
                communityId,
                { id: 9021n, firstName: 'Approver' },
                MembershipStatusEnum.ACTIVE
            );
            const other = yield* telegramAccountService.syncMember(
                foreignId,
                { id: 9022n, firstName: 'Other' },
                MembershipStatusEnum.ACTIVE
            );
            yield* accessService.grant({ communityId, personId: own, grantedBy: null });
            yield* accessService.grant({ communityId: foreignId, personId: other, grantedBy: null });

            const unknown = yield* groupSettingsService
                .load({ slug: 'guard-load', approverTgUserId: 777_777, chats: [chat(-9021)] })
                .pipe(Effect.flip);
            const outsider = yield* groupSettingsService
                .load({ slug: 'guard-load', approverTgUserId: 9022, chats: [chat(-9021)] })
                .pipe(Effect.flip);
            yield* groupSettingsService.load({ slug: 'guard-load-other', approverTgUserId: 9022, chats: [chat(-9022)] });
            yield* linkGroup(foreignId, { chatId: -9023 }, 9022);
            const known = yield* groupSettingsService
                .load({ slug: 'guard-load', approverTgUserId: 9021, chats: [chat(-9022)] })
                .pipe(Effect.flip);
            const linked = yield* groupSettingsService
                .load({ slug: 'guard-load', approverTgUserId: 9021, chats: [chat(-9023)] })
                .pipe(Effect.flip);
            const [row] = yield* db.select().from(community).where(eq(community.id, communityId));
            yield* groupSettingsService.load({ slug: 'guard-load', approverTgUserId: 9021, chats: [chat(-9024)] });
            yield* linkGroup(foreignId, { chatId: -9024 }, 9022);
            const stolen = yield* groupService
                .link({ communityId, chatId: -9024n, title: 'G', type: 'supergroup', actorPersonId: null })
                .pipe(Effect.flip);
            const [after] = yield* db.select().from(community).where(eq(community.id, communityId));

            expect([unknown, outsider].map(error => 'failure' in error && error.failure.code)).toEqual([
                'person_not_found',
                'person_not_found'
            ]);
            expect([known, linked].map(error => 'failure' in error && error.failure.code)).toEqual(['chat_not_linked', 'chat_not_linked']);
            expect(row).toMatchObject({ approverTgUserId: null });
            expect(row?.settings).not.toHaveProperty('groups');
            expect(stolen).toMatchObject({ failure: { code: 'chat_not_linked' } });
            expect(after?.liveSince).toBeNull();
            const remainingChats = yield* groupSettingsService.knownChatsOf(communityId);
            expect(remainingChats).toHaveLength(1);
        })
    );
});

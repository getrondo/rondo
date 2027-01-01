import { expect, layer } from '@effect/vitest';
import {
    type SessionIdType,
    type ActionSchema,
    CancelReasonEnum,
    ChatPurposeEnum,
    MembershipStatusEnum,
    SignupStatusEnum
} from '@rondo/contracts';
import { DbService, community, signup, telegramChat } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { AccessService } from '../../src/community/service/access.service.ts';
import { GroupSettingsService } from '../../src/community/service/group-settings.service.ts';
import { GroupService } from '../../src/group/service/group.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer, seedCommunity, seedConfig, linkGroup, proposeAs } from '../../src/testing.ts';
import { decidedAt } from '../@generic/constant/decided-at.constant.ts';
import { actionRow } from '../@generic/util/action-row.util.ts';
import { answerAs } from '../@generic/util/answer-as.util.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';
import { helpedGroup } from '../@generic/util/helped-group.util.ts';
import { helped } from '../@generic/util/helped.util.ts';

const epoch = new Date(0);

const cancelOf = (sessionId: SessionIdType, notify = false): typeof ActionSchema.Type => ({
    _tag: 'cancel_session',
    sessionId,
    reason: CancelReasonEnum.WEATHER,
    notify
});

layer(CoreTestLayer, { timeout: 60_000 })('the terms of a write', it => {
    it.effect('come from the proposal: a ✅ whose time ran out before the send posts nothing', () =>
        helpedGroup(function* ({ sentTo }) {
            const { communityId, sessionId } = yield* helped('terms-deadline', -9261, 9261);
            const actionId = yield* proposeAs(communityId, 42n, { _tag: 'announce_session', sessionId, chatId: '-9261' });
            yield* TestClock.adjust('31 minutes');
            const late = yield* answerAs(actionId, 42n, { now: epoch });

            expect(late).toMatchObject({ _tag: 'failed', failure: { code: 'not_approved' } });
            expect(sentTo(-9261, 'sendPoll')).toBe(0);
        })
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('the settings of the groups', it => {
    it.effect('name an organizer or owner as the approver, and a reconnected group keeps its topic', () =>
        helpedGroup(function* () {
            const groupService = yield* GroupService;

            const groupSettingsService = yield* GroupSettingsService;
            const accessService = yield* AccessService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('terms-load'));
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 9241n, firstName: 'Member' },
                MembershipStatusEnum.ACTIVE
            );
            const file = {
                slug: 'terms-load',
                approverTgUserId: 9241,
                chats: [{ chatId: -9241, title: 'G', purpose: ChatPurposeEnum.MAIN as const, weekdays: [], topicId: 3 }]
            };
            const member = yield* groupSettingsService.load(file).pipe(Effect.flip);
            const [before] = yield* db.select().from(community).where(eq(community.id, communityId));
            yield* accessService.grant({ communityId, personId, grantedBy: null });
            yield* groupSettingsService.load(file);
            const link = { communityId, chatId: -9241n, title: 'G', type: 'supergroup', actorPersonId: null };
            yield* groupService.link(link);
            const [first] = yield* db.select().from(telegramChat).where(eq(telegramChat.chatId, -9241n));
            yield* groupService.link({ ...link, topicId: 8 });
            yield* groupService.link({ ...link, type: 'group' });
            const [again] = yield* db.select().from(telegramChat).where(eq(telegramChat.chatId, -9241n));

            expect(member).toMatchObject({ failure: { code: 'not_admin' } });
            expect(before?.approverTgUserId).toBeNull();
            expect(before?.settings).not.toHaveProperty('groups');
            expect([first?.topicId, again?.topicId]).toEqual([3, 8]);
            expect([first?.kind, again?.kind]).toEqual(['supergroup', 'group']);
        })
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('a passed-on notice', it => {
    it.effect('whose mentions changed comes back refreshed, and only the fresh one is sent', () =>
        helpedGroup(function* ({ sentTo }) {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, ask } = yield* helped('terms-fresh', -9251, 9251);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9251' });
            const old = yield* ask(cancelOf(sessionId, true));
            yield* answerAs(old, 9251n, { now: decidedAt });
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 9252n, firstName: 'Newcomer' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId, status: SignupStatusEnum.IN });
            const fresh = yield* answerAs(old, 42n, { now: decidedAt });
            const request = fresh._tag === 'awaiting' ? fresh.request : null;
            const replaced = yield* actionRow(old);
            const early = sentTo(-9251, 'sendMessage');
            const stale = yield* answerAs(old, 42n, { now: decidedAt });
            const mine = yield* answerAs(request?.actionId ?? old, 9251n, { now: decidedAt });
            const done = yield* answerAs(request?.actionId ?? old, 42n, { now: decidedAt });

            expect(request).toMatchObject({ requestedBy: 9251n, approver: { tgUserId: 42n } });
            expect(request?.summary).toContain('Newcomer');
            expect(replaced?.status).toBe('expired');
            expect(early).toBe(0);
            expect([stale._tag, mine._tag]).toEqual(['expired', 'missing']);
            expect(done).toMatchObject({ _tag: 'done', requestedBy: 9251n });
            expect(sentTo(-9251, 'sendMessage')).toBe(1);
        })
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('a closure of its own', it => {
    it.effect('and line-ups are matched to their groups by id, also when two groups have one name', () =>
        helpedGroup(function* () {
            const groups = yield* GroupService;

            const { communityId, sessionId } = yield* helped('terms-names', -9281, 9281);
            yield* linkGroup(communityId, { chatId: -9282, purpose: ChatPurposeEnum.OTHER });
            const action: typeof ActionSchema.Type = {
                _tag: 'publish_teams',
                sessionId,
                teams: [],
                version: 1,
                fingerprint: '',
                preview: { text: '', to: ['Main'], chatIds: ['-9282'], clearsResult: false }
            };
            const actionId = yield* proposeAs(communityId, 42n, action);
            const actor = { communityId, actorPersonId: null };
            yield* groups.setSwitch({ ...actor, chatId: -9281n }, { isPosting: true });
            expect((yield* actionRow(actionId))?.status).toBe('proposed');

            yield* groups.setSwitch({ ...actor, chatId: -9282n }, { isPosting: true });
            expect((yield* actionRow(actionId))?.status).toBe('expired');
        })
    );

    it.effect('and a request that was refreshed can still be withdrawn, by who asked only', () =>
        helpedGroup(function* ({ sentTo }) {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, ask } = yield* helped('terms-withdraw', -9291, 9291);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9291' });
            const old = yield* ask(cancelOf(sessionId, true));
            yield* answerAs(old, 9291n, { now: decidedAt });
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 9292n, firstName: 'Newcomer' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId, status: SignupStatusEnum.IN });
            const fresh = yield* answerAs(old, 42n, { now: decidedAt });
            const again = fresh._tag === 'awaiting' ? fresh.request.actionId : old;
            const guest = yield* telegramAccountService.syncMember(
                communityId,
                { id: 9293n, firstName: 'Second' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId: guest, status: SignupStatusEnum.IN });
            const latest = yield* answerAs(again, 42n, { now: decidedAt });
            const foreign = yield* answerAs(old, 9292n, { confirm: false, now: decidedAt });
            const own = yield* answerAs(old, 9291n, { confirm: false, now: decidedAt });
            const late = yield* answerAs(latest._tag === 'awaiting' ? latest.request.actionId : old, 42n, { now: decidedAt });

            expect([fresh._tag, latest._tag, foreign._tag, late._tag]).toEqual(['awaiting', 'awaiting', 'missing', 'missing']);
            expect(own).toMatchObject({ _tag: 'rejected', requestedBy: 9291n });
            expect(sentTo(-9291, 'sendMessage')).toBe(0);
        })
    );
});

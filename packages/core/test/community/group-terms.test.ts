import { expect, layer } from '@effect/vitest';
import { DbService, community, signup, telegramChat } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';

import { groupsTouched } from '../../src/actions/groups-touched.ts';
import { linkChat } from '../../src/community/chat-links.ts';
import { AccessService } from '../../src/community/service/access.service.ts';
import { GroupSettingsService } from '../../src/community/service/group-settings.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer, seedCommunity, seedConfig, linkGroup, proposeAs } from '../../src/testing.ts';
import { actionRow } from '../@generic/util/action-row.util.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';
import { decide } from '../@generic/util/decide.util.ts';
import { helpedGroup } from '../@generic/util/helped-group.util.ts';
import { helped } from '../@generic/util/helped.util.ts';
import { withdrawAs } from '../@generic/util/withdraw-as.util.ts';

import type { ActionSchema } from '@rondo/contracts';

const epoch = new Date(0);
const decidedAt = new Date('2026-12-01T10:00:00Z');

const cancelOf = (sessionId: string, notify = false): typeof ActionSchema.Type => ({
    _tag: 'cancel_session',
    sessionId,
    reason: 'weather',
    notify
});

layer(CoreTestLayer, { timeout: 60_000 })('the terms of a write', it => {
    it.effect('come from the proposal: a ✅ whose time ran out before the send posts nothing', () =>
        helpedGroup(function* ({ sentTo }) {
            const { communityId, sessionId } = yield* helped('terms-deadline', -9261, 9261);
            const actionId = yield* proposeAs(communityId, 42n, { _tag: 'announce_session', sessionId, chatId: '-9261' });
            yield* TestClock.adjust('31 minutes');
            const late = yield* decide(actionId, 42n, epoch);

            expect(late).toMatchObject({ _tag: 'failed', failure: { code: 'not_approved' } });
            expect(sentTo(-9261, 'sendPoll')).toBe(0);
        })
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('the settings of the groups', it => {
    it.effect('name an organizer or owner as the approver, and a reconnected group keeps its topic', () =>
        helpedGroup(function* () {
            const groupSettingsService = yield* GroupSettingsService;
            const accessService = yield* AccessService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('terms-load'));
            const personId = yield* telegramAccountService.syncMember(communityId, { id: 9241n, firstName: 'Member' }, 'active');
            const file = {
                slug: 'terms-load',
                approverTgUserId: 9241,
                chats: [{ chatId: -9241, title: 'G', purpose: 'main' as const, weekdays: [], topicId: 3 }]
            };
            const member = yield* groupSettingsService.load(file).pipe(Effect.flip);
            const [before] = yield* db.select().from(community).where(eq(community.id, communityId));
            yield* accessService.grant({ communityId, personId, grantedBy: null });
            yield* groupSettingsService.load(file);
            const link = { communityId, chatId: -9241n, title: 'G', type: 'supergroup', actorPersonId: null };
            yield* linkChat(link);
            const [first] = yield* db.select().from(telegramChat).where(eq(telegramChat.chatId, -9241n));
            yield* linkChat({ ...link, topicId: 8 });
            yield* linkChat({ ...link, type: 'group' });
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
            yield* decide(old, 9251n);
            const personId = yield* telegramAccountService.syncMember(communityId, { id: 9252n, firstName: 'Newcomer' }, 'active');
            yield* db.insert(signup).values({ sessionId, personId, status: 'in' });
            const fresh = yield* decide(old, 42n);
            const request = fresh._tag === 'awaiting' ? fresh.request : null;
            const replaced = yield* actionRow(old);
            const early = sentTo(-9251, 'sendMessage');
            const stale = yield* decide(old, 42n);
            const mine = yield* decide(request?.actionId ?? old, 9251n);
            const done = yield* decide(request?.actionId ?? old, 42n);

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
            const { communityId, sessionId } = yield* helped('terms-names', -9281, 9281);
            yield* linkGroup(communityId, { chatId: -9282, purpose: 'other' });
            const action: typeof ActionSchema.Type = {
                _tag: 'publish_teams',
                sessionId,
                teams: [],
                version: 1,
                fingerprint: '',
                preview: { text: '', to: ['Main'], chatIds: ['-9282'], clearsResult: false }
            };
            const touched = yield* groupsTouched(action, { communityId, group: Option.none() });

            expect(touched.map(({ chatId }) => chatId)).toEqual([-9282n]);
        })
    );

    it.effect('and a request that was refreshed can still be withdrawn, by who asked only', () =>
        helpedGroup(function* ({ sentTo }) {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, ask } = yield* helped('terms-withdraw', -9291, 9291);
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId, chatId: '-9291' });
            const old = yield* ask(cancelOf(sessionId, true));
            yield* decide(old, 9291n);
            const personId = yield* telegramAccountService.syncMember(communityId, { id: 9292n, firstName: 'Newcomer' }, 'active');
            yield* db.insert(signup).values({ sessionId, personId, status: 'in' });
            const fresh = yield* decide(old, 42n);
            const again = fresh._tag === 'awaiting' ? fresh.request.actionId : old;
            const guest = yield* telegramAccountService.syncMember(communityId, { id: 9293n, firstName: 'Second' }, 'active');
            yield* db.insert(signup).values({ sessionId, personId: guest, status: 'in' });
            const latest = yield* decide(again, 42n);
            const foreign = yield* withdrawAs(old, 9292n, decidedAt);
            const own = yield* withdrawAs(old, 9291n, decidedAt);
            const late = yield* decide(latest._tag === 'awaiting' ? latest.request.actionId : old, 42n);

            expect([fresh._tag, latest._tag, foreign._tag, late._tag]).toEqual(['awaiting', 'awaiting', 'missing', 'missing']);
            expect(own).toMatchObject({ _tag: 'rejected', requestedBy: 9291n });
            expect(sentTo(-9291, 'sendMessage')).toBe(0);
        })
    );
});

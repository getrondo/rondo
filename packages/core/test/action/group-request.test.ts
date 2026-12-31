import { expect, layer } from '@effect/vitest';
import { DbService, session, telegramChat, telegramPoll } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { setChatSwitch } from '../../src/community/chat-links.ts';
import { CoreTestLayer, linkGroup, proposeAs } from '../../src/testing.ts';
import { actionRow } from '../@generic/util/action-row.util.ts';
import { decide } from '../@generic/util/decide.util.ts';
import { helpedGroup } from '../@generic/util/helped-group.util.ts';
import { helped } from '../@generic/util/helped.util.ts';

import type { ActionSchema } from '@rondo/contracts';

const laterKickoff = new Date('2026-12-01T12:00:00Z');
const lateConfirmation = new Date('2026-12-01T12:30:00Z');
const earlierKickoff = new Date('2026-12-01T08:00:00Z');
const confirmationAt = new Date('2026-12-01T10:20:00Z');
layer(CoreTestLayer, { timeout: 60_000 })('a request', it => {
    it.effect('ends 30 minutes later after the kick-off, and at a kick-off that was moved forward', () =>
        helpedGroup(function* () {
            const db = yield* DbService;
            const { sessionId, ask } = yield* helped('guard-time', -9071, 9071);
            const action: typeof ActionSchema.Type = { _tag: 'cancel_session', sessionId, reason: 'weather', notify: false };
            yield* db.insert(telegramPoll).values({ pollId: 'guard-time', chatId: -9071n, messageId: 71, sessionId, options: ['in'] });
            const moved = yield* ask(action);
            yield* decide(moved, 9071n);
            const atKickoff = yield* actionRow(moved);
            yield* db.update(session).set({ startsAt: laterKickoff }).where(eq(session.id, sessionId));
            const late = yield* decide(moved, 42n, lateConfirmation);
            yield* db.update(session).set({ startsAt: earlierKickoff }).where(eq(session.id, sessionId));
            const started = yield* ask(action);
            yield* decide(started, 9071n);
            const afterKickoff = yield* actionRow(started);
            const intime = yield* decide(started, 42n, confirmationAt);

            expect(atKickoff?.expiresAt.toISOString()).toBe('2026-12-04T18:00:00.000Z');
            expect(late._tag).toBe('expired');
            expect(afterKickoff?.expiresAt.toISOString()).toBe('2026-12-01T10:30:00.000Z');
            expect(intime._tag).toBe('done');
        })
    );

    it.effect('for another group survives the opening of this one', () =>
        helpedGroup(function* () {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* helped('guard-drain', -9081, 9081);
            yield* linkGroup(communityId, { chatId: -9082, title: 'Second', purpose: 'other' });
            const here = yield* proposeAs(communityId, 42n, { _tag: 'announce_session', sessionId, chatId: '-9082' });
            const there = yield* proposeAs(communityId, 42n, { _tag: 'announce_session', sessionId, chatId: '-9081' });
            const person = yield* proposeAs(communityId, 42n, { _tag: 'create_person', displayName: 'X' });
            yield* setChatSwitch({ communityId, chatId: -9082n, actorPersonId: null }, { isPosting: true });
            const rows = yield* Effect.all(
                Array.from([here, there, person], id => actionRow(id)),
                { concurrency: 1 }
            );
            const [second] = yield* db.select().from(telegramChat).where(eq(telegramChat.chatId, -9082n));

            expect(second?.isPosting).toBe(true);
            expect(rows.map(row => row?.status)).toEqual(['expired', 'proposed', 'proposed']);
        })
    );
});

import { expect, layer } from '@effect/vitest';
import { requireStored, DbService, lineupDelivery, person, session, teamDraft, teamMember, telegramChat } from '@rondo/db';
import { refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';

import { LineupPlanService } from '../../src/team/service/lineup-plan.service.ts';
import { LineupPublishService } from '../../src/team/service/lineup-publish.service.ts';
import { TeamDraftService } from '../../src/team/service/team-draft.service.ts';
import { setColour } from '../../src/team/util/set-colour.util.ts';
import { swapPlayers } from '../../src/team/util/swap-players.util.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';
import { planForGroups } from '../@generic/util/plan-for-groups.util.ts';
import { publishPlanned } from '../@generic/util/publish-planned.util.ts';
import { publishWhile } from '../@generic/util/publish-while.util.ts';
import { recordLineup } from '../@generic/util/record-lineup.util.ts';
import { twoGroupGame } from '../@generic/util/two-group-game.util.ts';

const epoch = new Date(0);
const freshClaim = new Date(61_000);

const statusesOf = Effect.fn('test.statusesOf')(function* (game: Pick<typeof lineupDelivery.$inferSelect, 'sessionId'>) {
    const db = yield* DbService;
    const rows = yield* db
        .select({ chatId: lineupDelivery.chatId, status: lineupDelivery.status })
        .from(lineupDelivery)
        .where(eq(lineupDelivery.sessionId, game.sessionId));

    return new Map(rows.map(row => [Number(row.chatId), row.status]));
});

layer(CoreTestLayer, { timeout: 60_000 })('team delivery', it => {
    it.effect('keeps the receipt of one group when another times out, never resends by itself and resends once on its ticket', () =>
        recordLineup(function* ({ blocked, sendsTo }) {
            const game = yield* twoGroupGame('delivery-uncertain', [-7101, -7102], 71_000);
            blocked.set(-7102, new Error('socket hang up'));
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const first = yield* publishPlanned(game).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            expect(logs.flat()).toEqual(['lineup_delivery_failed', 'TelegramApiError sendMessage', { isUncertain: true }]);
            blocked.delete(-7102);
            const afterTimeout = yield* statusesOf(game);
            const quiet = yield* publishPlanned(game);
            const plan = yield* planForGroups(game);
            const ticket = (plan.deliveries.find(delivery => delivery.chatId === -7102n)?.token ?? '').slice(0, 8);
            const retried = yield* publishPlanned(game, ticket);
            const again = yield* publishPlanned(game, ticket);

            expect(first.deliveries.map(delivery => delivery.status)).toEqual(['sent', 'uncertain']);
            expect(afterTimeout.get(-7101)).toBe('sent');
            expect(afterTimeout.get(-7102)).toBe('uncertain');
            expect(quiet.deliveries.map(delivery => delivery.status)).toEqual(['unchanged', 'uncertain']);
            expect(retried.deliveries.map(delivery => delivery.status)).toEqual(['unchanged', 'sent']);
            expect(again.deliveries.map(delivery => delivery.status)).toEqual(['unchanged', 'unchanged']);
            expect(sendsTo(-7101)).toEqual(['sendMessage']);
            expect(sendsTo(-7102)).toEqual(['sendMessage']);
        })
    );

    it.effect('sends again only to a group that refused the send, and edits only when the posted text changed', () =>
        recordLineup(function* ({ blocked, sendsTo }) {
            const teamDraftService = yield* TeamDraftService;

            const game = yield* twoGroupGame('delivery-refused', [-7201, -7202], 72_000);
            blocked.set(-7202, refusal('sendMessage', 'Forbidden: bot was kicked from the supergroup chat', { error_code: 403 }));
            const first = yield* publishPlanned(game);
            blocked.delete(-7202);
            const second = yield* publishPlanned(game);
            const unchanged = yield* publishPlanned(game);
            const db = yield* DbService;
            const [row] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, game.sessionId));
            const recoloured = yield* teamDraftService.change(
                { sessionId: game.sessionId, version: row?.version ?? 0, key: 'c', actorPersonId: null },
                state => Effect.succeed(setColour(state, 0, 'green'))
            );
            const edited = yield* publishPlanned(game);
            blocked.set(-7201, refusal('editMessageText', 'Bad Request: message can not be edited'));
            const first0 = yield* requireStored(recoloured.row.state.teams[0]?.[0]);
            const first1 = yield* requireStored(recoloured.row.state.teams[1]?.[0]);
            yield* teamDraftService.change(
                { sessionId: game.sessionId, version: recoloured.row.version, key: 'w', actorPersonId: null },
                state => Effect.succeed(swapPlayers(state, first0, first1))
            );
            const refusedEdit = yield* publishPlanned(game);
            const kept = yield* statusesOf(game);
            blocked.delete(-7201);
            const retriedEdit = yield* publishPlanned(game);

            expect(first.deliveries.map(delivery => delivery.status)).toEqual(['sent', 'refused']);
            expect(second.deliveries.map(delivery => delivery.status)).toEqual(['unchanged', 'sent']);
            expect(unchanged.deliveries.map(delivery => delivery.status)).toEqual(['unchanged', 'unchanged']);
            expect(edited.deliveries.map(delivery => delivery.status)).toEqual(['edited', 'edited']);
            expect(refusedEdit.deliveries.map(delivery => delivery.status)).toEqual(['refused', 'edited']);
            expect(kept.get(-7201)).toBe('sent');
            expect(retriedEdit.deliveries.map(delivery => delivery.status)).toEqual(['edited', 'unchanged']);
            expect(sendsTo(-7201).filter(method => method === 'sendMessage')).toHaveLength(1);
        })
    );

    it.effect('refuses a ✅ whose groups, topic or text changed after the preview and sends nothing', () =>
        recordLineup(function* ({ recorder }) {
            const lineupPlanService = yield* LineupPlanService;
            const lineupPublishService = yield* LineupPublishService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-bound', [-7301, -7302], 73_000);
            const input = {
                ...game,
                locale: 'uk' as const,
                actorPersonId: null,
                approval: ownerApproval,
                privateChatId: null,
                fallback: Option.none()
            };
            const plan = yield* lineupPlanService.plan(input);
            yield* db.update(telegramChat).set({ topicId: 9 }).where(eq(telegramChat.chatId, -7302n));
            const moved = yield* lineupPublishService
                .publish({ ...input, version: plan.version, fingerprint: plan.fingerprint })
                .pipe(Effect.flip);
            const fresh = yield* lineupPlanService.plan(input);
            yield* db.update(person).set({ displayName: 'Renamed' }).where(eq(person.displayName, 'Player0'));
            const renamed = yield* lineupPublishService
                .publish({ ...input, version: fresh.version, fingerprint: fresh.fingerprint })
                .pipe(Effect.flip);
            const current = yield* lineupPlanService.plan(input);
            const sent = yield* lineupPublishService.publish({ ...input, version: current.version, fingerprint: current.fingerprint });

            expect(moved).toMatchObject({ failure: { code: 'lineup_changed' } });
            expect(renamed).toMatchObject({ failure: { code: 'lineup_changed' } });
            expect(sent.deliveries.map(delivery => delivery.status)).toEqual(['sent', 'sent']);
            expect(recorder.calls.filter(call => call.payload.chat_id === -7302).map(call => call.payload.message_thread_id)).toEqual([9]);
        })
    );

    it.effect('stops a publish that a newer one took over and never stores its squad over the newer one', () =>
        recordLineup(function* ({ sendsTo }) {
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-taken-over', [-7901, -7902], 79_000);
            const newer = '00000000-0000-4000-8000-000000000002';
            const takeOver = db
                .update(teamDraft)
                .set({ publishToken: newer, publishAt: epoch })
                .where(eq(teamDraft.sessionId, game.sessionId));
            const { published } = yield* publishWhile(game, takeOver);
            const [draft] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, game.sessionId));
            const members = yield* db.select().from(teamMember).where(eq(teamMember.sessionId, game.sessionId));

            expect(published).toMatchObject({ _tag: 'Success', success: { deliveries: [{ status: 'sent' }, { status: 'busy' }] } });
            expect(sendsTo(-7902)).toEqual([]);
            expect(draft?.publishToken).toBe(newer);
            expect(draft?.publishedAt).toBeNull();
            expect(members).toEqual([]);
        })
    );

    it.effect('sends nothing more once the game is cancelled between two sends', () =>
        recordLineup(function* ({ sendsTo }) {
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-cancelled-midway', [-7911, -7912], 79_100);
            const cancel = db.update(session).set({ status: 'cancelled' }).where(eq(session.id, game.sessionId));
            const { published } = yield* publishWhile(game, cancel);

            expect(published).toMatchObject({
                _tag: 'Success',
                success: { deliveries: [{ status: 'sent' }, { status: 'refused', failure: { code: 'game_over' } }] }
            });
            expect(sendsTo(-7912)).toEqual([]);
        })
    );

    it.effect('sends a new message instead of editing when the group moved the line-up to another topic', () =>
        recordLineup(function* ({ recorder, sendsTo }) {
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-topic', [-7941, -7942], 79_400);
            yield* publishPlanned(game);
            yield* db.update(telegramChat).set({ topicId: 7 }).where(eq(telegramChat.chatId, -7941n));
            const plan = yield* planForGroups(game);
            yield* publishPlanned(game);
            const last = recorder.calls.findLast(call => call.payload.chat_id === -7941);

            expect(plan.deliveries[0]?.messageId).toBeNull();
            expect(sendsTo(-7941)).toEqual(['sendMessage', 'sendMessage']);
            expect(last?.payload.message_thread_id).toBe(7);
        })
    );

    it.effect('treats a fresh claim as busy without a retry, runs one publish of a game at a time and refuses a cancelled game', () =>
        recordLineup(function* ({ blocked, sendsTo }) {
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-busy', [-7701, -7702], 77_000);
            yield* db
                .update(teamDraft)
                .set({ publishToken: '00000000-0000-4000-8000-000000000001', publishAt: epoch })
                .where(eq(teamDraft.sessionId, game.sessionId));
            const held = yield* publishPlanned(game);
            yield* TestClock.adjust('61 seconds');
            blocked.set(-7702, new Error('socket hang up'));
            yield* publishPlanned(game);
            blocked.delete(-7702);
            yield* db.update(lineupDelivery).set({ status: 'claimed', updatedAt: freshClaim }).where(eq(lineupDelivery.chatId, -7702n));
            const plan = yield* planForGroups(game);
            const ticket = (plan.deliveries.find(delivery => delivery.chatId === -7702n)?.token ?? '').slice(0, 8);
            const busy = yield* publishPlanned(game, ticket);
            yield* TestClock.adjust('61 seconds');
            const retried = yield* publishPlanned(game, ticket);
            yield* db.update(session).set({ status: 'cancelled' }).where(eq(session.id, game.sessionId));
            const cancelled = yield* publishPlanned(game).pipe(Effect.flip);

            expect(held.deliveries.map(delivery => delivery.status)).toEqual(['busy', 'busy']);
            expect(plan.deliveries.map(delivery => delivery.stored)).toEqual(['sent', 'busy']);
            expect(busy.deliveries.map(delivery => delivery.status)).toEqual(['unchanged', 'busy']);
            expect(retried.deliveries.map(delivery => delivery.status)).toEqual(['unchanged', 'sent']);
            expect(sendsTo(-7701)).toEqual(['sendMessage']);
            expect(cancelled).toMatchObject({ failure: { code: 'game_over' } });
        })
    );
});

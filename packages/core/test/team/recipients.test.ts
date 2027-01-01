import { expect, layer } from '@effect/vitest';
import { LocaleEnum, MembershipStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, importedPoll, messageRef, signup, teamDraft, telegramChat, ImportedPollKindEnum } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { ActionSummaryService } from '../../src/action/service/action-summary.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { ResultService } from '../../src/record/service/result.service.ts';
import { LineupPlanService } from '../../src/team/service/lineup-plan.service.ts';
import { TeamDraftService } from '../../src/team/service/team-draft.service.ts';
import { swapPlayers } from '../../src/team/util/swap-players.util.ts';
import { CoreTestLayer, teamsActionAsOwner } from '../../src/testing.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';
import { publishPlanned } from '../@generic/util/publish-planned.util.ts';
import { recordLineup } from '../@generic/util/record-lineup.util.ts';
import { twoGroupGame } from '../@generic/util/two-group-game.util.ts';

const afterKickoff = new Date('2026-12-04T20:30:00Z');
const postedLater = new Date('2026-12-01T10:00:00Z');
const postedEarlier = new Date('2026-12-01T09:00:00Z');

layer(CoreTestLayer, { timeout: 60_000 })('team recipients', it => {
    it.effect('posts the assistant proposal only over the draft it showed and only with the players still in the game', () =>
        recordLineup(function* ({ sendsTo }) {
            const teamDraftService = yield* TeamDraftService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-assistant', [-7501, -7502], 75_000);
            const action = yield* teamsActionAsOwner({ communityId: game.communityId, sessionId: game.sessionId }, null);
            const [row] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, game.sessionId));
            const first = requiredId(action.teams[0]?.players[0]?.personId);
            const second = requiredId(action.teams[1]?.players[0]?.personId);
            yield* teamDraftService.change(
                { sessionId: game.sessionId, version: row?.version ?? 0, key: 'w', actorPersonId: null },
                state => Effect.succeed(swapPlayers(state, first, second))
            );
            const stale = yield* confirmAsOwner(game.communityId, action);
            const fresh = yield* teamsActionAsOwner({ communityId: game.communityId, sessionId: game.sessionId }, null);
            const done = yield* confirmAsOwner(game.communityId, fresh);

            expect(stale).toMatchObject({ _tag: 'failed' });
            expect(done).toMatchObject({ _tag: 'done' });
            expect(sendsTo(-7501)).toEqual(['sendMessage']);
        })
    );

    it.effect('refuses the assistant post when someone joined after the confirmation was shown', () =>
        recordLineup(function* ({ sendsTo }) {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-assistant-joiner', [-7961, -7962], 79_600);
            const action = yield* teamsActionAsOwner({ communityId: game.communityId, sessionId: game.sessionId }, null);
            const newcomer = yield* telegramAccountService.syncMember(
                game.communityId,
                { id: 79_699n, firstName: 'Newcomer' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId: game.sessionId, personId: newcomer, status: SignupStatusEnum.IN });
            const done = yield* confirmAsOwner(game.communityId, action);

            expect(done).toMatchObject({ _tag: 'failed' });
            expect(sendsTo(-7961)).toEqual([]);
        })
    );

    it.effect('plans the line-up for the admin when the poll is in a chat the bot does not have', () =>
        recordLineup(function* () {
            const lineupPlanService = yield* LineupPlanService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-unlinked', [-7971, -7972], 79_700);
            yield* db.delete(telegramChat).where(eq(telegramChat.communityId, game.communityId));
            const plan = yield* lineupPlanService.plan({ ...game, locale: LocaleEnum.UK, privateChatId: 4242, fallback: Option.none() });

            expect(plan.deliveries.map(delivery => delivery.chatId)).toEqual([4242n]);
        })
    );

    it.effect('plans an imported poll for its own chat, and for the admin when that chat is not linked', () =>
        recordLineup(function* () {
            const lineupPlanService = yield* LineupPlanService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-imported', [-7981, -7982], 79_800);
            yield* db.delete(messageRef).where(eq(messageRef.entityId, game.sessionId));
            yield* db.insert(importedPoll).values({
                pollId: 'imported-elsewhere',
                communityId: game.communityId,
                sessionId: game.sessionId,
                chatId: -7989,
                messageId: 1,
                postedAt: postedLater,
                kind: ImportedPollKindEnum.PARTICIPATION,
                answers: 2
            });
            const fallback = Option.some({ chatId: -7981n, topicId: null });
            const unlinked = yield* lineupPlanService.plan({ ...game, locale: LocaleEnum.UK, privateChatId: 4244, fallback });
            yield* db.update(importedPoll).set({ chatId: -7982 }).where(eq(importedPoll.pollId, 'imported-elsewhere'));
            const linked = yield* lineupPlanService.plan({ ...game, locale: LocaleEnum.UK, privateChatId: 4244, fallback });

            yield* db.insert(importedPoll).values({
                pollId: 'imported-second',
                communityId: game.communityId,
                sessionId: game.sessionId,
                chatId: -7981,
                messageId: 2,
                postedAt: postedEarlier,
                kind: ImportedPollKindEnum.PARTICIPATION,
                answers: 2
            });
            const both = yield* lineupPlanService.plan({ ...game, locale: LocaleEnum.UK, privateChatId: 4244, fallback });

            expect(new Set(both.deliveries.map(delivery => delivery.chatId))).toEqual(new Set([-7981n, -7982n]));
            expect(unlinked.deliveries.map(delivery => delivery.chatId)).toEqual([4244n]);
            expect(linked.deliveries.map(delivery => delivery.chatId)).toEqual([-7982n]);
        })
    );

    it.effect('shows in the assistant confirmation every destination, the exact post and that the result will be cleared', () =>
        recordLineup(function* () {
            const actionSummaryService = yield* ActionSummaryService;

            const teamDraftService = yield* TeamDraftService;
            const resultService = yield* ResultService;

            const game = yield* twoGroupGame('delivery-assistant-preview', [-7801, -7802], 78_000);
            yield* publishPlanned(game);
            yield* resultService.record({ ...game, winner: 1, actorPersonId: null, now: afterKickoff });
            const { row } = yield* teamDraftService.open(game.communityId, game.sessionId, null);
            const { teams } = row.state;
            const action = yield* teamsActionAsOwner({ communityId: game.communityId, sessionId: game.sessionId }, [
                { ordinal: 1, players: [...(teams[1] ?? [])].map(personId => ({ personId, displayName: '', isGk: false })) },
                { ordinal: 2, players: [...(teams[0] ?? [])].map(personId => ({ personId, displayName: '', isGk: false })) }
            ]);
            const summary = yield* actionSummaryService.describe(action, LocaleEnum.UK, game.communityId);

            expect(summary).toContain('Надішлю в «Group 1» і в «Group 2»:');
            expect(summary).toContain('Player0');
            expect(summary).not.toContain('<');
            expect(summary).toContain('⚠️ Склади змінилися після результату: результат вечора скинеться.');
        })
    );
});

import { layer, expect } from '@effect/vitest';
import { type SessionIdType, type CommunityIdType, MembershipStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { TelegramAccountService, TeamDraftService, swapPlayers, TeamScheduleService } from '@rondo/core';
import { seedGame } from '@rondo/core/testing';
import { DbService, signup, session } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { proposeTeamsFor } from '../../src/team/handler/propose-teams-for.handler.ts';
import { TeamNoticeService } from '../../src/team/service/team-notice.service.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const at = (time: string) => new Date(`2026-11-27T${time}:00Z`);

const lateJoiner = Effect.fn('test.lateJoiner')(function* (communityId: CommunityIdType, sessionId: SessionIdType, id: number) {
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const personId = yield* telegramAccountService.syncMember(
        communityId,
        { id: BigInt(id), firstName: `Late${id}` },
        MembershipStatusEnum.ACTIVE
    );
    yield* db.insert(signup).values({ sessionId, personId, status: SignupStatusEnum.IN });

    return personId;
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('when the team proposal and notes go out', it => {
    it.effect('skips a due proposal for a game deleted after it was listed', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('proposal-deleted');
            yield* db.delete(session).where(eq(session.id, sessionId));

            const outcome = yield* proposeTeamsFor({ id: sessionId, communityId, startsAt: at('18:00') }, at('17:00'));
            expect(outcome).toBe('skipped');
            expect(recorder.calls).toHaveLength(0);
        })
    );

    it.effect('judges the hourly check by its full hour, so a late run does not propose an hour early', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* teamsGame('teams-due-hour', { groupChatId: -3501, adminId: 351, players: 10 });
            yield* db
                .update(session)
                .set({ startsAt: at('19:10') })
                .where(eq(session.id, sessionId));
            const game = { id: sessionId, communityId, startsAt: at('19:10') };
            const late = yield* proposeTeamsFor(game, at('17:15'));
            const due = yield* proposeTeamsFor(game, at('18:05'));

            expect(late).toBe('skipped');
            expect(due).toBe('proposed');
        })
    );

    it.effect('sends late notes only after a proposal, five minutes after the later of the proposal and the last note', () =>
        recordTelegram(function* () {
            const { notifyRosterChange } = yield* TeamNoticeService;

            const teamDraftService = yield* TeamDraftService;

            const { communityId, sessionId } = yield* teamsGame('teams-due-notes', { groupChatId: -3502, adminId: 352, players: 10 });
            yield* teamDraftService.open(communityId, sessionId, null);
            yield* lateJoiner(communityId, sessionId, 935_201);
            yield* teamDraftService.markRosterChanged(sessionId, at('16:30'));
            const beforeProposal = yield* notifyRosterChange(sessionId, at('16:31'));
            yield* proposeTeamsFor({ id: sessionId, communityId, startsAt: at('18:00') }, at('17:00'));
            yield* lateJoiner(communityId, sessionId, 935_202);
            yield* teamDraftService.markRosterChanged(sessionId, at('17:02'));
            const tooSoon = yield* notifyRosterChange(sessionId, at('17:03'));
            const afterPause = yield* notifyRosterChange(sessionId, at('17:06'));

            expect(beforeProposal).toBe(false);
            expect(tooSoon).toBe(false);
            expect(afterPause).toBe(true);
        })
    );

    it.effect('places players who joined since the draft was made before proposing, rebuilding a draft nobody touched', () =>
        recordTelegram(function* ({ recorder }) {
            const teamDraftService = yield* TeamDraftService;

            const untouched = yield* teamsGame('teams-due-fresh', { groupChatId: -3503, adminId: 353, players: 10 });
            yield* teamDraftService.open(untouched.communityId, untouched.sessionId, null);
            const fresh = yield* lateJoiner(untouched.communityId, untouched.sessionId, 935_301);
            yield* proposeTeamsFor({ id: untouched.sessionId, communityId: untouched.communityId, startsAt: at('18:00') }, at('17:00'));
            const rebuilt = yield* teamDraftService.load(untouched.sessionId);
            const touched = yield* teamsGame('teams-due-touched', { groupChatId: -3504, adminId: 354, players: 10 });
            const { row } = yield* teamDraftService.open(touched.communityId, touched.sessionId, null);
            const first = requiredId(row.state.teams[0]?.[0]);
            const second = requiredId(row.state.teams[1]?.[0]);
            yield* teamDraftService.change({ sessionId: touched.sessionId, version: row.version, key: 'w', actorPersonId: null }, state =>
                Effect.succeed(swapPlayers(state, first, second))
            );
            const joined = yield* lateJoiner(touched.communityId, touched.sessionId, 935_401);
            yield* proposeTeamsFor({ id: touched.sessionId, communityId: touched.communityId, startsAt: at('18:00') }, at('17:00'));
            const placed = yield* teamDraftService.load(touched.sessionId);
            const text = String(recorder.calls.findLast(call => call.payload.chat_id === 354)?.payload.text);

            expect(Option.getOrNull(rebuilt)?.state.pending).toEqual([]);
            expect(Option.getOrNull(rebuilt)?.state.teams.flat()).toContain(fresh);
            expect(Option.getOrNull(placed)?.state.pending).toEqual([]);
            expect(Option.getOrNull(placed)?.state.teams.flat()).toContain(joined);
            expect(Option.getOrNull(placed)?.state.teams[1]).toContain(first);
            expect(text).not.toContain('🆕');
        })
    );

    it.effect('takes over a proposal nobody got after 15 minutes, and never one that reached an admin', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const teamScheduleService = yield* TeamScheduleService;

            const cut = yield* teamsGame('teams-due-cut', { groupChatId: -3505, adminId: 355, players: 10 });
            const game = { id: cut.sessionId, communityId: cut.communityId, startsAt: at('18:00') };
            yield* teamDraftService.open(cut.communityId, cut.sessionId, null);
            const isClaimed = yield* teamScheduleService.claimProposal(cut.sessionId, at('17:05'));
            const fresh = yield* proposeTeamsFor(game, at('17:19'));
            const stale = yield* proposeTeamsFor(game, at('17:20'));
            const reached = yield* proposeTeamsFor(game, at('17:50'));

            expect(isClaimed).toBe(true);
            expect([fresh, stale, reached]).toEqual(['skipped', 'proposed', 'skipped']);
        })
    );
});

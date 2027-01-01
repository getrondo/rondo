import { expect, layer } from '@effect/vitest';
import { type PersonIdType, MembershipStatusEnum, SignupRoleEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, signup } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { TeamDraftService } from '../../src/team/service/team-draft.service.ts';
import { playersOf } from '../../src/team/util/players-of.util.ts';
import { rebalanced } from '../../src/team/util/rebalanced.util.ts';
import { swapPlayers } from '../../src/team/util/swap-players.util.ts';
import { toggleKeeper } from '../../src/team/util/toggle-keeper.util.ts';
import { undo } from '../../src/team/util/undo.util.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { playedGame } from '../@generic/util/played-game.util.ts';

layer(CoreTestLayer, { timeout: 60_000 })('team draft', it => {
    it.effect('opens one draft per game, applies a tap once, tells a double tap from another admin and undoes', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;

            const { communityId, sessionId } = yield* playedGame('draft-taps', 14, 81_000);
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);
            const again = yield* teamDraftService.open(communityId, sessionId, null);
            const first = requiredId(row.state.teams[0]?.[0]);
            const second = requiredId(row.state.teams[1]?.[0]);
            const tap = { sessionId, version: row.version, key: '1:w', actorPersonId: null };
            const swapped = yield* teamDraftService.change(tap, state => Effect.succeed(swapPlayers(state, first, second)));
            const doubled = yield* teamDraftService.change(tap, state => Effect.succeed(swapPlayers(state, first, second)));
            const other = yield* teamDraftService.change({ ...tap, key: '2:w' }, state =>
                Effect.succeed(swapPlayers(state, first, second))
            );
            const undone = yield* teamDraftService.change({ ...tap, version: swapped.row.version, key: '1:u' }, state =>
                Effect.succeed(undo(state))
            );

            expect(row.state.teams.map(members => members.length)).toEqual([7, 7]);
            expect(row.state.variants).toHaveLength(3);
            expect(again.row.version).toBe(row.version);
            expect(swapped._tag).toBe('changed');
            expect(swapped.row.state.teams[0]).toContain(second);
            expect(doubled._tag).toBe('repeat');
            expect(other._tag).toBe('stale');
            expect(undone.row.state.teams).toEqual(row.state.teams);
        })
    );

    it.effect('drops a player who left, keeps a joiner aside and places him with the fewest moves', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-roster', 12, 82_000);
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);
            yield* db
                .update(signup)
                .set({ status: SignupStatusEnum.OUT })
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, requiredId(people[5]))));
            const late = yield* telegramAccountService.syncMember(
                communityId,
                { id: 82_100n, firstName: 'Late' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId: late, status: SignupStatusEnum.IN });
            const reopened = yield* teamDraftService.open(communityId, sessionId, null);
            const placed = rebalanced(reopened.inputs, reopened.row.state);
            const moved = playersOf(row.state).filter(
                personId =>
                    personId !== people[5] &&
                    row.state.teams.findIndex(members => members.includes(personId)) !==
                        placed.teams.findIndex(members => members.includes(personId))
            );

            expect(reopened.row.state.pending).toEqual([late]);
            expect(reopened.row.state.joined).toEqual([late]);
            expect(reopened.row.state.left).toEqual([people[5]]);
            expect(playersOf(reopened.row.state)).not.toContain(people[5]);
            expect(placed.pending).toEqual([]);
            expect(placed.teams.flat()).toContain(late);
            expect(moved.length).toBeLessThanOrEqual(1);
        })
    );

    it.effect('adds a goalkeeper who voted after the draft was made to the keepers', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* playedGame('draft-late-keeper', 8, 89_990);
            yield* teamDraftService.open(communityId, sessionId, null);
            const keeper = yield* telegramAccountService.syncMember(
                communityId,
                { id: 89_999n, firstName: 'Late keeper' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId: keeper, status: SignupStatusEnum.IN, role: SignupRoleEnum.GK });
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);

            expect(row.state.keepers).toContain(keeper);
        })
    );

    it.effect('follows a vote to or from goalkeeper and keeps a keeper the admin set by hand', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-keeper-vote', 8, 90_200);
            const former = requiredId(people[0]);
            const changed = requiredId(people[2]);
            const opened = yield* teamDraftService.open(communityId, sessionId, null);
            const role = (personId: PersonIdType, value: SignupRoleEnum) =>
                db
                    .update(signup)
                    .set({ role: value })
                    .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, personId)));
            yield* role(former, SignupRoleEnum.FIELD);
            yield* role(changed, SignupRoleEnum.GK);
            const voted = yield* teamDraftService.open(communityId, sessionId, null);
            yield* teamDraftService.change({ sessionId, version: voted.row.version, key: 'k', actorPersonId: null }, state =>
                Effect.succeed(toggleKeeper(state, changed))
            );
            const kept = yield* teamDraftService.open(communityId, sessionId, null);

            expect(opened.row.state.keepers).toContain(former);
            expect(voted.row.state.keepers).toContain(changed);
            expect(voted.row.state.keepers).not.toContain(former);
            expect(kept.row.state.keepers).not.toContain(changed);
        })
    );
});

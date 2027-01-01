import { expect, layer } from '@effect/vitest';
import { LocaleEnum, RecordSourceEnum, SignupStatusEnum } from '@rondo/contracts';
import {
    requireStored,
    DbService,
    attendance,
    lineupDelivery,
    ratingEvent,
    signup,
    team,
    teamDraft,
    teamMember,
    AttendanceOutcomeEnum,
    RatingModelEnum
} from '@rondo/db';
import { refusal } from '@rondo/telegram/testing';
import { and, desc, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';

import { addMillis, ResultService, LineupPlanService, LineupPublishService, TeamDraftService, setColour } from '../../src/index.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';
import { planForGroups } from '../@generic/util/plan-for-groups.util.ts';
import { publishPlanned } from '../@generic/util/publish-planned.util.ts';
import { recordLineup } from '../@generic/util/record-lineup.util.ts';
import { swapFirsts } from '../@generic/util/swap-firsts.util.ts';
import { twoGroupGame } from '../@generic/util/two-group-game.util.ts';

const afterKickoff = new Date('2026-12-04T20:30:00Z');

// A recorded result, then the first players of the two teams swapped
const resultThenSwap = Effect.fn('test.resultThenSwap')(function* (game: Parameters<typeof swapFirsts>[0]) {
    const resultService = yield* ResultService;

    yield* resultService.record({ ...game, winner: 1, actorPersonId: null, now: afterKickoff });
    yield* swapFirsts(game);
});

layer(CoreTestLayer, { timeout: 60_000 })('team published results', it => {
    it.effect('stores exactly the posted squad and keeps the result through a republish that does not change it', () =>
        recordLineup(function* () {
            const teamDraftService = yield* TeamDraftService;
            const resultService = yield* ResultService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-squad', [-7401, -7402], 74_000);
            yield* TestClock.setTime(afterKickoff.getTime());
            const posted = yield* publishPlanned(game);
            yield* resultService.record({ ...game, winner: 1, actorPersonId: null, now: afterKickoff });
            const [row] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, game.sessionId));
            expect(row?.publishedAt).toEqual(afterKickoff);
            const recoloured = yield* teamDraftService.change(
                { sessionId: game.sessionId, version: row?.version ?? 0, key: 'c', actorPersonId: null },
                state => Effect.succeed(setColour(state, 1, 'yellow'))
            );
            const plan = yield* planForGroups(game);
            yield* publishPlanned(game);
            const ranks = yield* db.select({ rank: team.rank }).from(team).where(eq(team.sessionId, game.sessionId)).orderBy(team.ordinal);
            const members = yield* db
                .select({ personId: teamMember.personId, ordinal: team.ordinal })
                .from(teamMember)
                .innerJoin(team, eq(team.id, teamMember.teamId))
                .where(eq(teamMember.sessionId, game.sessionId));
            const events = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, game.sessionId));

            expect(posted.deliveries.map(delivery => delivery.status)).toEqual(['sent', 'sent']);
            expect(plan.clearsResult).toBe(false);
            expect(ranks.map(entry => entry.rank)).toEqual([1, 2]);
            expect(events).toHaveLength(8);
            expect(
                members.toSorted((left, right) => left.personId.localeCompare(right.personId)).map(entry => [entry.personId, entry.ordinal])
            ).toEqual(
                recoloured.row.state.teams
                    .flatMap((personIds, index) => personIds.map(personId => [personId, index + 1]))
                    .toSorted((left, right) => String(left[0]).localeCompare(String(right[0])))
            );
        })
    );

    it.effect('refuses before any send a changed squad whose result can no longer be reverted', () =>
        recordLineup(function* ({ sendsTo }) {
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-not-revertible', [-7991, -7992], 79_900);
            const later = yield* twoGroupGame('delivery-not-revertible-later', [-79_931, -79_932], 799_300);
            yield* publishPlanned(game);
            yield* resultThenSwap(game);
            const [event] = yield* db
                .select()
                .from(ratingEvent)
                .where(eq(ratingEvent.sessionId, game.sessionId))
                .orderBy(desc(ratingEvent.at))
                .limit(1);
            const latest = yield* Effect.fromOption(Option.fromNullishOr(event));
            yield* db.insert(ratingEvent).values({
                personId: latest.personId,
                activityId: latest.activityId,
                model: RatingModelEnum.OPENSKILL_PL,
                sessionId: later.sessionId,
                muBefore: 25,
                muAfter: 26,
                sigmaBefore: 8,
                sigmaAfter: 7,
                at: addMillis(latest.at, 1000)
            });
            const refused = yield* publishPlanned(game).pipe(Effect.flip);

            expect(refused).toMatchObject({ failure: { code: 'result_recorded' } });
            expect(sendsTo(-7991)).toEqual(['sendMessage']);
        })
    );

    it.effect('recounts the same winner after an attendance correction', () =>
        recordLineup(function* () {
            const resultService = yield* ResultService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-recount', [-8001, -8002], 80_000);
            yield* publishPlanned(game);
            const evening = afterKickoff;
            yield* resultService.record({ ...game, winner: 1, actorPersonId: null, now: evening });
            const [missing] = yield* db
                .select({ personId: teamMember.personId })
                .from(teamMember)
                .where(eq(teamMember.sessionId, game.sessionId));
            yield* db.insert(attendance).values({
                sessionId: game.sessionId,
                personId: yield* requireStored(missing?.personId),
                outcome: AttendanceOutcomeEnum.NO_SHOW,
                source: RecordSourceEnum.MANUAL
            });
            yield* resultService.record({ ...game, winner: 1, actorPersonId: null, now: evening });
            const rated = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, game.sessionId));

            expect(rated).toHaveLength(7);
        })
    );

    it.effect('keeps the old message id when a new message instead of the refused edit is refused too', () =>
        recordLineup(function* ({ blocked }) {
            const lineupPlanService = yield* LineupPlanService;
            const lineupPublishService = yield* LineupPublishService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-new-refused', [-8011, -8012], 80_100);
            yield* publishPlanned(game);
            const [before] = yield* db.select().from(lineupDelivery).where(eq(lineupDelivery.chatId, -8011n));
            yield* swapFirsts(game);
            blocked.set(-8011, refusal('sendMessage', 'Bad Request: not enough rights'));
            const input = {
                ...game,
                locale: LocaleEnum.UK,
                actorPersonId: null,
                approval: ownerApproval,
                privateChatId: null,
                fallback: Option.none(),
                asNewMessage: true
            };
            const plan = yield* lineupPlanService.plan(input);
            yield* lineupPublishService.publish({ ...input, version: plan.version, fingerprint: plan.fingerprint });
            blocked.delete(-8011);
            const [after] = yield* db.select().from(lineupDelivery).where(eq(lineupDelivery.chatId, -8011n));

            expect(after?.messageId).toBe(before?.messageId);
        })
    );

    it.effect('keeps the recorded result when the changed squad could not be delivered', () =>
        recordLineup(function* ({ blocked }) {
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-result-kept', [-7601, -7602], 76_000);
            yield* publishPlanned(game);
            yield* resultThenSwap(game);
            blocked.set(-7601, refusal('editMessageText', 'Bad Request: message can not be edited'));
            blocked.set(-7602, refusal('editMessageText', 'Bad Request: message can not be edited'));
            yield* publishPlanned(game);
            blocked.delete(-7601);
            blocked.delete(-7602);
            const ranks = yield* db.select({ rank: team.rank }).from(team).where(eq(team.sessionId, game.sessionId)).orderBy(team.ordinal);
            const events = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, game.sessionId));

            yield* publishPlanned(game);
            const cleared = yield* db.select({ rank: team.rank }).from(team).where(eq(team.sessionId, game.sessionId));
            const left = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, game.sessionId));

            expect(ranks.map(entry => entry.rank)).toEqual([1, 2]);
            expect(events).toHaveLength(8);
            expect(cleared.map(entry => entry.rank)).toEqual([null, null]);
            expect(left).toEqual([]);
        })
    );

    it.effect('keeps the recorded result and the stored squad when the changed squad may not have arrived', () =>
        recordLineup(function* ({ blocked }) {
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-result-uncertain', [-7931, -7932], 79_300);
            yield* publishPlanned(game);
            const before = yield* db
                .select({ personId: teamMember.personId, teamId: teamMember.teamId })
                .from(teamMember)
                .where(eq(teamMember.sessionId, game.sessionId));
            yield* resultThenSwap(game);
            blocked.set(-7931, new Error('socket hang up'));
            blocked.set(-7932, new Error('socket hang up'));
            const published = yield* publishPlanned(game);
            blocked.delete(-7931);
            blocked.delete(-7932);
            const ranks = yield* db.select({ rank: team.rank }).from(team).where(eq(team.sessionId, game.sessionId)).orderBy(team.ordinal);
            const after = yield* db
                .select({ personId: teamMember.personId, teamId: teamMember.teamId })
                .from(teamMember)
                .where(eq(teamMember.sessionId, game.sessionId));

            expect(published.deliveries.map(delivery => delivery.status)).toEqual(['uncertain', 'uncertain']);
            expect(ranks.map(entry => entry.rank)).toEqual([1, 2]);
            expect(after.toSorted((a, b) => a.personId.localeCompare(b.personId))).toEqual(
                before.toSorted((a, b) => a.personId.localeCompare(b.personId))
            );
        })
    );

    it.effect('rates only who played: not a sign-up that is out and not a marked no-show', () =>
        recordLineup(function* () {
            const teamDraftService = yield* TeamDraftService;
            const resultService = yield* ResultService;
            const db = yield* DbService;
            const game = yield* twoGroupGame('delivery-result-roster', [-7951, -7952], 79_500);
            yield* publishPlanned(game);
            const { row } = yield* teamDraftService.open(game.communityId, game.sessionId, null);
            const out = yield* requireStored(row.state.teams[0]?.[1]);
            const missing = yield* requireStored(row.state.teams[1]?.[1]);
            yield* db
                .update(signup)
                .set({ status: SignupStatusEnum.OUT })
                .where(and(eq(signup.sessionId, game.sessionId), eq(signup.personId, out)));
            yield* db.insert(attendance).values({
                sessionId: game.sessionId,
                personId: missing,
                outcome: AttendanceOutcomeEnum.NO_SHOW,
                source: RecordSourceEnum.MANUAL
            });
            yield* resultService.record({ ...game, winner: 1, actorPersonId: null, now: afterKickoff });
            const rated = yield* db
                .select({ personId: ratingEvent.personId })
                .from(ratingEvent)
                .where(eq(ratingEvent.sessionId, game.sessionId));

            expect(rated).toHaveLength(6);
            expect(rated.map(entry => entry.personId)).not.toContain(out);
            expect(rated.map(entry => entry.personId)).not.toContain(missing);
        })
    );
});

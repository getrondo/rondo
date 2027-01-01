import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { requireStored, DbService, lineupDelivery, person, session, team, teamDraft, teamMember } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Random from 'effect/Random';

import { ErasureService } from '../../src/person/service/erasure.service.ts';
import { ResultService } from '../../src/record/service/result.service.ts';
import { ScheduleService } from '../../src/schedule/service/schedule.service.ts';
import { TeamDraftService } from '../../src/team/service/team-draft.service.ts';
import { LocalPostgresLayer, raceDatabaseUrl } from '../../src/testing.ts';
import { planForGroups } from '../@generic/util/plan-for-groups.util.ts';
import { publishPlanned } from '../@generic/util/publish-planned.util.ts';
import { publishWhile } from '../@generic/util/publish-while.util.ts';
import { swapFirsts } from '../@generic/util/swap-firsts.util.ts';
import { twoGroupGame } from '../@generic/util/two-group-game.util.ts';

const afterKickoff = new Date('2026-12-04T20:30:00Z');
const epoch = new Date(0);
const pastStart = new Date('2020-01-01T18:00:00Z');
const cutoff = new Date('2021-01-01T00:00:00Z');

const postgresLayer = LocalPostgresLayer(raceDatabaseUrl);

type Game = Parameters<typeof planForGroups>[0];

const game = Effect.fn('test.game')(function* (slug: string) {
    const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);

    return yield* twoGroupGame(`${slug}-${base}`, [-96_000_000 - base, -97_000_000 - base], base);
});

const resultOf = Effect.fn('test.resultOf')(function* (target: Game) {
    const resultService = yield* ResultService;
    return yield* resultService.record({ ...target, winner: 1, actorPersonId: null, now: afterKickoff });
});

const teamOfPlayer = Effect.fn('test.teamOfPlayer')(function* (target: Game, personId: typeof person.$inferSelect.id) {
    const db = yield* DbService;
    const rows = yield* db
        .select({ ordinal: team.ordinal, personId: teamMember.personId })
        .from(teamMember)
        .innerJoin(team, eq(team.id, teamMember.teamId))
        .where(eq(teamMember.sessionId, target.sessionId));

    return rows.find(row => row.personId === personId)?.ordinal ?? null;
});

const statusOf = Effect.fn('test.statusOf')(function* (target: Game) {
    const db = yield* DbService;
    const [row] = yield* db.select({ status: session.status }).from(session).where(eq(session.id, target.sessionId));

    return row?.status;
});

layer(postgresLayer, { timeout: 120_000, excludeTestServices: true })('a line-up publish on a real Postgres', it => {
    it.effect.skipIf(isEmptyString(raceDatabaseUrl))('makes a result and the end of the game wait for the line-up that is being sent', () =>
        recordTelegram(function* () {
            const scheduleService = yield* ScheduleService;
            const db = yield* DbService;
            const target = yield* game('publish-defer');
            yield* publishPlanned(target);
            const moved = yield* swapFirsts(target);
            yield* db.update(session).set({ startsAt: pastStart }).where(eq(session.id, target.sessionId));
            const result = yield* publishWhile(target, Effect.flip(resultOf(target)));
            const finish = yield* swapFirsts(target).pipe(Effect.andThen(publishWhile(target, scheduleService.finishPast(cutoff))));
            const status = yield* statusOf(target);
            const later = yield* scheduleService.finishPast(cutoff);

            expect(result.during).toMatchObject({ _tag: 'Success', value: { failure: { code: 'publish_busy' } } });
            expect(result.published._tag).toBe('Success');
            expect(finish.during).toMatchObject({ _tag: 'Success', value: { finished: 0, failed: 0 } });
            expect(status).toBe('open');
            expect(later.finished).toBeGreaterThanOrEqual(1);
            const movedTeam = yield* teamOfPlayer(target, moved);
            expect(movedTeam).toBe(2);
        })
    );

    it.effect.skipIf(isEmptyString(raceDatabaseUrl))('never replaces the squad of a result recorded after the claim ran out', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const target = yield* game('publish-result');
            yield* publishPlanned(target);
            const moved = yield* swapFirsts(target);
            const expireAndRecord = db
                .update(teamDraft)
                .set({ publishAt: epoch })
                .where(eq(teamDraft.sessionId, target.sessionId))
                .pipe(Effect.andThen(resultOf(target)));
            const raced = yield* publishWhile(target, expireAndRecord);
            const kept = yield* teamOfPlayer(target, moved);
            const ranks = yield* db
                .select({ rank: team.rank })
                .from(team)
                .where(eq(team.sessionId, target.sessionId))
                .orderBy(team.ordinal);
            const plan = yield* planForGroups(target);

            expect(raced.during._tag).toBe('Success');
            expect(raced.published).toMatchObject({ _tag: 'Failure', failure: { failure: { code: 'teams_unsaved' } } });
            expect(kept).toBe(2);
            expect(ranks.map(row => row.rank)).toEqual([1, 2]);
            expect(plan.clearsResult).toBe(true);
            expect(plan.deliveries.map(delivery => delivery.isDue)).toEqual([true, true]);
        })
    );

    it.effect.skipIf(isEmptyString(raceDatabaseUrl))('stores no squad of a game cancelled during the send', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const db = yield* DbService;
            const target = yield* game('publish-cancel');
            const { row } = yield* teamDraftService.open(target.communityId, target.sessionId, null);
            const cancel = db.update(session).set({ status: 'cancelled' }).where(eq(session.id, target.sessionId));
            const raced = yield* publishWhile(target, cancel);

            expect(raced.published).toMatchObject({
                _tag: 'Success',
                success: { deliveries: [{ status: 'sent' }, { status: 'refused', failure: { code: 'game_over' } }] }
            });
            const cancelledTeam = yield* teamOfPlayer(target, yield* requireStored(row.state.teams[0]?.[0]));
            expect(cancelledTeam).toBeNull();
        })
    );

    it.effect.skipIf(isEmptyString(raceDatabaseUrl))(
        'stores the squad with the first receipt, so an interrupted publish is never without it',
        () =>
            recordTelegram(function* () {
                const teamDraftService = yield* TeamDraftService;
                const db = yield* DbService;
                const telegram = yield* TelegramService;
                const target = yield* game('publish-cut');
                const { row } = yield* teamDraftService.open(target.communityId, target.sessionId, null);
                const isSecond = yield* Deferred.make<boolean>();
                let sends = 0;
                const fiber = yield* Effect.forkChild(
                    publishPlanned(target).pipe(
                        Effect.provideService(TelegramService, {
                            ...telegram,
                            call: (method, request) => {
                                sends += 1;

                                return sends === 1
                                    ? telegram.call(method, request)
                                    : Deferred.succeed(isSecond, true).pipe(Effect.andThen(Effect.never));
                            }
                        })
                    )
                );
                yield* Deferred.await(isSecond);
                const ordinal = yield* teamOfPlayer(target, yield* requireStored(row.state.teams[0]?.[0]));
                yield* Fiber.interrupt(fiber);
                yield* db.update(teamDraft).set({ publishAt: epoch }).where(eq(teamDraft.sessionId, target.sessionId));
                const retried = yield* publishPlanned(target);

                expect(ordinal).toBe(1);
                expect(retried.deliveries[0]?.status).toBe('unchanged');
                const retriedTeam = yield* teamOfPlayer(target, yield* requireStored(row.state.teams[0]?.[0]));
                expect(retriedTeam).toBe(1);
            })
    );

    it.effect.skipIf(isEmptyString(raceDatabaseUrl))('never answers unchanged for a receipt whose squad is not stored', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const db = yield* DbService;
            const target = yield* game('publish-orphan');
            const { row } = yield* teamDraftService.open(target.communityId, target.sessionId, null);
            yield* publishPlanned(target);
            yield* db.delete(team).where(eq(team.sessionId, target.sessionId));
            const retried = yield* publishPlanned(target);
            const receipts = yield* db.select().from(lineupDelivery).where(eq(lineupDelivery.sessionId, target.sessionId));

            expect(retried.deliveries.map(delivery => delivery.status)).toEqual(['edited', 'edited']);
            expect(receipts.map(receipt => receipt.status)).toEqual(['sent', 'sent']);
            const storedTeam = yield* teamOfPlayer(target, yield* requireStored(row.state.teams[1]?.[0]));
            expect(storedTeam).toBe(2);
        })
    );

    it.effect.skipIf(isEmptyString(raceDatabaseUrl))(
        'stops at an erasure during the send: nothing more is posted and no name is stored',
        () =>
            recordTelegram(function* ({ recorder }) {
                const teamDraftService = yield* TeamDraftService;
                const erasureService = yield* ErasureService;
                const db = yield* DbService;
                const target = yield* game('publish-erase');
                const { row } = yield* teamDraftService.open(target.communityId, target.sessionId, null);
                const personId = yield* requireStored(row.state.teams[0]?.[0]);
                const [erasedPlayer] = yield* db.select({ name: person.displayName }).from(person).where(eq(person.id, personId));
                const callsBefore = recorder.calls.length;
                const tokenOf = db
                    .select({ token: teamDraft.publishToken })
                    .from(teamDraft)
                    .where(eq(teamDraft.sessionId, target.sessionId));
                const raced = yield* publishWhile(
                    target,
                    erasureService.erase({ communityId: target.communityId, personId }).pipe(Effect.andThen(tokenOf))
                );
                const receipts = yield* db.select().from(lineupDelivery).where(eq(lineupDelivery.sessionId, target.sessionId));
                const posted = recorder.calls.length - callsBefore;

                expect(raced.during).toMatchObject({ _tag: 'Success', value: [{ token: null }] });
                expect(raced.published).toMatchObject({
                    _tag: 'Success',
                    success: { deliveries: [{ status: 'uncertain' }, { status: 'busy' }] }
                });
                expect(posted).toBe(1);
                expect(receipts.map(receipt => [receipt.status, receipt.text])).toEqual([
                    ['uncertain', null],
                    ['uncertain', null]
                ]);
                const erasedTeam = yield* teamOfPlayer(target, personId);
                expect(erasedTeam).toBeNull();

                const plan = yield* planForGroups(target);
                expect(plan.deliveries.map(({ html }) => html).join('\n')).not.toContain(erasedPlayer?.name ?? '');
                yield* publishPlanned(target, receipts[0]?.token ?? '');
                const republishedTeam = yield* teamOfPlayer(target, personId);
                expect(republishedTeam).toBe(1);
            })
    );
});

import { expect, layer } from '@effect/vitest';
import { LocaleEnum, SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, auditLog, lineupEntry, rating, ratingEvent, session, team, EntryResolutionEnum, RatingModelEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, asc, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { SquadService } from '../../src/lineup/service/squad.service.ts';
import { ResultService } from '../../src/record/service/result.service.ts';
import { LineupPlanService } from '../../src/team/service/lineup-plan.service.ts';
import { LineupPublishService } from '../../src/team/service/lineup-publish.service.ts';
import { TeamDraftService } from '../../src/team/service/team-draft.service.ts';
import { TeamPreferenceService } from '../../src/team/service/team-preference.service.ts';
import { CoreTestLayer, linkGroup } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';
import { playedGame } from '../@generic/util/played-game.util.ts';

const afterKickoff = new Date('2026-12-04T20:30:00Z');
const beforeKickoff = new Date('2026-12-04T17:00:00Z');
const nextMorning = new Date('2026-12-05T08:00:00Z');

layer(CoreTestLayer, { timeout: 60_000 })('record results', it => {
    it.effect('stores the one-tap result per team, updates strength confidentially and lets the same evening correct it once', () =>
        recordTelegram(function* () {
            const teamPreferenceService = yield* TeamPreferenceService;
            const teamDraftService = yield* TeamDraftService;
            const lineupPlanService = yield* LineupPlanService;
            const lineupPublishService = yield* LineupPublishService;
            const resultService = yield* ResultService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-result', 10, 83_000);
            yield* teamPreferenceService.setSeedRating({
                communityId,
                personId: requiredId(people[3]),
                tier: 'strong',
                actorPersonId: null
            });
            yield* teamDraftService.open(communityId, sessionId, null);
            yield* linkGroup(communityId, { chatId: -830 });
            const input = {
                communityId,
                sessionId,
                locale: LocaleEnum.UK,
                actorPersonId: null,
                approval: ownerApproval,
                privateChatId: null,
                fallback: Option.some({ chatId: -830n, topicId: null })
            };
            const plan = yield* lineupPlanService.plan(input);
            yield* lineupPublishService.publish({
                ...input,
                version: plan.version,
                fingerprint: plan.fingerprint
            });
            const evening = afterKickoff;
            const ranks = yield* resultService.record({ communityId, sessionId, winner: 1, actorPersonId: null, now: evening });
            const corrected = yield* resultService.record({ communityId, sessionId, winner: 2, actorPersonId: null, now: evening });
            const twice = yield* resultService
                .record({
                    communityId,
                    sessionId,
                    winner: 1,
                    actorPersonId: null,
                    now: nextMorning
                })
                .pipe(Effect.flip);
            const stored = yield* db.select({ rank: team.rank }).from(team).where(eq(team.sessionId, sessionId)).orderBy(asc(team.ordinal));
            const learned = yield* db.select().from(rating).where(eq(rating.model, RatingModelEnum.OPENSKILL_PL));
            const events = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, sessionId));
            const [audit] = yield* db
                .select({ diff: auditLog.diff })
                .from(auditLog)
                .where(and(eq(auditLog.entityId, sessionId), eq(auditLog.action, 'teams.result')));

            expect(ranks).toEqual({ ranks: [1, 2], isCorrection: false });
            expect(corrected).toEqual({ ranks: [2, 1], isCorrection: true });
            expect(stored.map(row => row.rank)).toEqual([2, 1]);
            expect(learned.filter(row => people.includes(row.personId)).map(row => row.games)).toEqual(Array.from({ length: 10 }, () => 1));
            expect(twice._tag).toBe('ActionFailedError');
            expect(learned.filter(row => people.includes(row.personId))).toHaveLength(10);
            expect(events).toHaveLength(10);
            expect(events.filter(event => event.muAfter > event.muBefore)).toHaveLength(5);
            expect(audit?.diff).toEqual({ winner: 1, isCorrection: false });
        })
    );

    it.effect(
        'rates the posted members, reverts the result even when the teams were stored again, and lets a tier replace a learned rating',
        () =>
            recordTelegram(function* () {
                const teamDraftService = yield* TeamDraftService;
                const lineupPlanService = yield* LineupPlanService;
                const lineupPublishService = yield* LineupPublishService;
                const teamPreferenceService = yield* TeamPreferenceService;
                const resultService = yield* ResultService;
                const db = yield* DbService;
                const { communityId, sessionId, people } = yield* playedGame('draft-rated', 10, 87_000);
                yield* teamDraftService.open(communityId, sessionId, null);
                yield* linkGroup(communityId, { chatId: -870 });
                const input = {
                    communityId,
                    sessionId,
                    locale: LocaleEnum.UK,
                    actorPersonId: null,
                    approval: ownerApproval,
                    privateChatId: null,
                    fallback: Option.some({ chatId: -870n, topicId: null })
                };
                const plan = yield* lineupPlanService.plan(input);
                yield* lineupPublishService.publish({ ...input, version: plan.version, fingerprint: plan.fingerprint });
                const [game] = yield* db.select({ activityId: session.activityId }).from(session).where(eq(session.id, sessionId));
                const absent = requiredId(people[9]);
                yield* db.insert(rating).values({
                    personId: absent,
                    activityId: requiredId(game?.activityId),
                    model: RatingModelEnum.OPENSKILL_PL,
                    mu: 40,
                    sigma: 2,
                    games: 30
                });
                const evening = afterKickoff;
                yield* resultService.record({ communityId, sessionId, winner: 1, actorPersonId: null, now: evening });
                const [event] = yield* db
                    .select()
                    .from(ratingEvent)
                    .where(and(eq(ratingEvent.sessionId, sessionId), eq(ratingEvent.personId, absent)));
                yield* db.update(team).set({ rank: null }).where(eq(team.sessionId, sessionId));
                const again = yield* resultService.record({ communityId, sessionId, winner: 1, actorPersonId: null, now: evening });
                const events = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, sessionId));
                const [games] = yield* db
                    .select({ games: rating.games })
                    .from(rating)
                    .where(and(eq(rating.personId, absent), eq(rating.model, RatingModelEnum.OPENSKILL_PL)));
                yield* teamPreferenceService.setSeedRating({ communityId, personId: absent, tier: 'new', actorPersonId: null });
                const learned = yield* db
                    .select()
                    .from(rating)
                    .where(and(eq(rating.personId, absent), eq(rating.model, RatingModelEnum.OPENSKILL_PL)));

                expect(event?.muBefore).toBe(40);
                expect(again.isCorrection).toBe(true);
                expect(events).toHaveLength(10);
                expect(games?.games).toBe(31);
                expect(learned).toEqual([]);
            })
    );

    it.effect('records the result of an imported line-up from its entries and offers none without a squad', () =>
        recordTelegram(function* () {
            const resultService = yield* ResultService;
            const squadService = yield* SquadService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-imported', 4, 89_000);
            yield* db.insert(team).values([1, 2].map(ordinal => ({ sessionId, ordinal })));
            const empty = yield* squadService.storedTeams(sessionId);
            yield* db.insert(lineupEntry).values([
                ...people.map((personId, index) => ({
                    sessionId,
                    messageId: 1,
                    teamOrdinal: (index % 2) + 1,
                    position: index + 1,
                    personId,
                    resolvedBy: EntryResolutionEnum.MANUAL
                })),
                {
                    sessionId,
                    messageId: 1,
                    teamOrdinal: 1,
                    position: 9,
                    guestOfPersonId: people[0],
                    isGuest: true,
                    resolvedBy: EntryResolutionEnum.MANUAL as const
                }
            ]);
            const shown = yield* squadService.storedTeams(sessionId);
            yield* resultService.record({ communityId, sessionId, winner: 1, actorPersonId: null, now: afterKickoff });
            const events = yield* db
                .select({ personId: ratingEvent.personId })
                .from(ratingEvent)
                .where(eq(ratingEvent.sessionId, sessionId));

            expect(empty).toEqual([]);
            expect(shown).toHaveLength(2);
            expect(events.map(event => event.personId).toSorted()).toEqual([...people].toSorted());
        })
    );

    it.effect('records a result only after the kick-off, for a game that is on and for a team of its squad', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const lineupPlanService = yield* LineupPlanService;
            const lineupPublishService = yield* LineupPublishService;
            const resultService = yield* ResultService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* playedGame('draft-result-checks', 8, 89_700);
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);
            yield* linkGroup(communityId, { chatId: -897 });
            const input = {
                communityId,
                sessionId,
                locale: LocaleEnum.UK,
                actorPersonId: null,
                approval: ownerApproval,
                privateChatId: null,
                fallback: Option.some({ chatId: -897n, topicId: null })
            };
            const plan = yield* lineupPlanService.plan(input);
            yield* lineupPublishService.publish({ ...input, version: row.version, fingerprint: plan.fingerprint });
            const early = yield* resultService
                .record({
                    communityId,
                    sessionId,
                    winner: 1,
                    actorPersonId: null,
                    now: beforeKickoff
                })
                .pipe(Effect.flip);
            const unknown = yield* resultService
                .record({
                    communityId,
                    sessionId,
                    winner: 5,
                    actorPersonId: null,
                    now: afterKickoff
                })
                .pipe(Effect.flip);
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            const cancelled = yield* resultService
                .record({
                    communityId,
                    sessionId,
                    winner: 1,
                    actorPersonId: null,
                    now: afterKickoff
                })
                .pipe(Effect.flip);

            expect(early).toMatchObject({ failure: { code: 'game_not_started' } });
            expect(unknown).toMatchObject({ failure: { code: 'team_not_found' } });
            expect(cancelled).toMatchObject({ failure: { code: 'game_over' } });
        })
    );
});

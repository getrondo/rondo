import { expect, layer } from '@effect/vitest';
import {
    type ActionIdType,
    type SessionIdType,
    type CommunityIdType,
    type ActionSchema,
    CancelReasonEnum,
    LocaleEnum,
    RecordSourceEnum,
    SessionStatusEnum,
    SignupStatusEnum
} from '@rondo/contracts';
import { requiredId, testId } from '@rondo/contracts/testing';
import { DbService, attendance, pendingAction, person, session, signup, AttendanceOutcomeEnum } from '@rondo/db';
import { interruptSend, recordTelegram } from '@rondo/telegram/testing';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';

import { ActionSummaryService } from '../../src/action/service/action-summary.service.ts';
import { ActionService } from '../../src/action/service/action.service.ts';
import { DecisionService } from '../../src/action/service/decision.service.ts';
import { ProposalService } from '../../src/action/service/proposal.service.ts';
import { PersonMergeService } from '../../src/person/service/person-merge.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { LineupPlanService } from '../../src/team/service/lineup-plan.service.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig, seedGame } from '../../src/testing.ts';

const admin = 42n;

const contextFor = (chatId: bigint | null) => (communityId: CommunityIdType) =>
    Effect.succeed({
        communityId,
        timezone: 'Europe/Vienna',
        group: Option.fromNullishOr(chatId).pipe(Option.map(id => ({ chatId: id, topicId: null }))),
        groupLocale: LocaleEnum.UK,
        actorPersonId: null
    });

layer(CoreTestLayer, { timeout: 60_000 })('confirmed admin actions', it => {
    it.effect('runs a proposal only after its requester confirms it', () =>
        recordTelegram(function* ({ recorder }) {
            const actionSummaryService = yield* ActionSummaryService;
            const proposalService = yield* ProposalService;
            const decisionService = yield* DecisionService;

            const db = yield* DbService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('actions-fc'));
            yield* linkGroup(communityId, { chatId: -100 });
            const action: typeof ActionSchema.Type = {
                _tag: 'create_session',
                localDate: '2026-12-05',
                localTime: '10:00',
                venueId: venueIdByName.get('Park Field') ?? null,
                capacityMax: 16,
                fieldsPlanned: 2,
                title: null,
                announce: true
            };
            const summary = yield* actionSummaryService.describe(action, LocaleEnum.UK, communityId);
            const actionId = yield* proposalService.propose({ communityId, tgUserId: admin, action, summary });
            const before = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const stranger = yield* decisionService.decide({ actionId, tgUserId: 7n, confirm: true, context: contextFor(-100n) });
            const confirmed = yield* decisionService.decide({ actionId, tgUserId: admin, confirm: true, context: contextFor(-100n) });
            const again = yield* decisionService.decide({ actionId, tgUserId: admin, confirm: true, context: contextFor(-100n) });
            const after = yield* db.select().from(session).where(eq(session.communityId, communityId));

            const sent = recorder.calls.find(call => call.method === 'sendPoll')?.payload;

            expect(summary).toBe(
                `➕ Нова гра: Сб 05.12 10:00 · Park Field, 2 поля, 16 місць і опублікувати опитування в групі:\n\n${String(sent?.question)}\n\n▫️ ✅ Граю\n▫️ ❌ Не граю`
            );
            expect(recorder.calls.at(-1)).toMatchObject({ method: 'pinChatMessage', payload: { chat_id: -100 } });
            expect(sent).toMatchObject({ options: [{ text: '✅ Граю' }, { text: '❌ Не граю' }] });
            expect(before).toHaveLength(0);
            expect(stranger._tag).toBe('missing');
            expect(confirmed._tag).toBe('done');
            expect(again._tag).toBe('missing');
            expect(after).toMatchObject([{ fieldsPlanned: 2 }]);
            expect(recorder.calls.filter(call => call.method === 'sendPoll')).toHaveLength(1);
        })
    );

    it.effect('distinguishes missing games and teams from failed queries', () =>
        recordTelegram(function* () {
            const lineupPlanService = yield* LineupPlanService;
            const sessionService = yield* SessionService;

            const { communityId } = yield* seedCommunity(seedConfig('query-failure'));
            const missing = testId.session('00000000-0000-7000-8000-000000000000');
            const plan = (sessionId: SessionIdType) =>
                lineupPlanService.plan({ sessionId, communityId, locale: LocaleEnum.UK, privateChatId: null, fallback: Option.none() });
            const noSession = yield* Effect.flip(sessionService.require(communityId, missing));
            expect(noSession).toMatchObject({ failure: { code: 'session_not_found' } });
            const noTeams = yield* Effect.flip(plan(missing));
            expect(noTeams).toMatchObject({ failure: { code: 'no_teams' } });
            expect((yield* Effect.flip(sessionService.require(communityId, testId.session('bad-id'))))._tag).toBe(
                'EffectDrizzleQueryError'
            );
            expect((yield* Effect.flip(plan(testId.session('bad-id'))))._tag).toBe('EffectDrizzleQueryError');
        })
    );

    it.effect('keeps the proposal pending when kickoff cannot be checked on either tap', () =>
        recordTelegram(function* () {
            const proposalService = yield* ProposalService;
            const decisionService = yield* DecisionService;

            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('kickoff-failure'));
            yield* linkGroup(communityId, { chatId: -2003 });
            const action: typeof ActionSchema.Type = {
                _tag: 'announce_session',
                sessionId: testId.session('bad-id'),
                chatId: '-2003'
            };
            const actionId = yield* proposalService.propose({ communityId, tgUserId: 55n, action, summary: 'kickoff' });
            const decide = (tgUserId: bigint) => decisionService.decide({ actionId, tgUserId, confirm: true, context: contextFor(-2003n) });
            expect((yield* Effect.flip(decide(55n)))._tag).toBe('EffectDrizzleQueryError');
            yield* db.update(pendingAction).set({ approverTgUserId: admin }).where(eq(pendingAction.id, actionId));
            expect((yield* Effect.flip(decide(admin)))._tag).toBe('EffectDrizzleQueryError');
            const [stored] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));
            expect(stored).toMatchObject({ status: 'proposed', decidedAt: null, result: null });
        })
    );

    it.effect('leaves a proposal unclaimed when its preview cannot be read', () =>
        recordTelegram(function* ({ recorder }) {
            const proposalService = yield* ProposalService;
            const decisionService = yield* DecisionService;

            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('preview-failure');
            yield* linkGroup(communityId, { chatId: -2001 });
            const action: typeof ActionSchema.Type = {
                _tag: 'update_session',
                sessionId,
                notify: true,
                venueId: testId.venue('bad-id')
            };
            const actionId = yield* proposalService.propose({ communityId, tgUserId: admin, action, summary: 'preview' });
            yield* db.update(pendingAction).set({ approverTgUserId: admin }).where(eq(pendingAction.id, actionId));
            const error = yield* Effect.flip(
                decisionService.decide({ actionId, tgUserId: admin, confirm: true, context: contextFor(-2001n) })
            );
            const [stored] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

            expect(error._tag).toBe('EffectDrizzleQueryError');
            expect(stored).toMatchObject({ status: 'proposed', decidedAt: null, result: null });
            expect(recorder.calls.filter(call => call.payload.chat_id === -2001)).toEqual([]);
        })
    );

    it.effect('records an interrupted poll as uncertain and never runs its confirmation twice', () =>
        recordTelegram(function* ({ recorder }) {
            const actionSummaryService = yield* ActionSummaryService;
            const proposalService = yield* ProposalService;
            const decisionService = yield* DecisionService;

            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('action-interrupted');
            yield* linkGroup(communityId, { chatId: -2002 });
            const action: typeof ActionSchema.Type = { _tag: 'announce_session', sessionId };
            const summary = yield* actionSummaryService.describe(action, LocaleEnum.UK, communityId);
            const actionId = yield* proposalService.propose({ communityId, tgUserId: admin, action, summary });
            const decide = decisionService.decide({ actionId, tgUserId: admin, confirm: true, context: contextFor(-2002n) });
            yield* interruptSend(decide, 'sendPoll');
            const [stored] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));
            expect(stored).toMatchObject({ status: 'confirmed', result: null });
            yield* TestClock.adjust('64 seconds');
            expect((yield* decide)._tag).toBe('missing');
            yield* TestClock.adjust('2 seconds');
            const uncertain = yield* decide;
            expect(uncertain).toMatchObject({ _tag: 'failed', failure: { code: 'result_uncertain' } });
            expect((yield* decide)._tag).toBe('missing');
            expect(recorder.calls.filter(call => call.payload.chat_id === -2002)).toEqual([]);
        })
    );

    it.effect('does not misreport a missing merge function as conflicting records', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('merge-offline'));
            const [first, second] = yield* db
                .insert(person)
                .values(['A', 'B'].map(displayName => ({ displayName, source: RecordSourceEnum.MANUAL })))
                .returning();
            const failure = yield* db
                .transaction(() =>
                    Effect.gen(function* () {
                        const personMergeService = yield* PersonMergeService;

                        yield* db.execute(sql`alter function identity.merge_person(uuid, uuid) rename to unavailable`);
                        return yield* personMergeService.merge({
                            communityId,
                            fromPersonId: requiredId(first?.id),
                            intoPersonId: requiredId(second?.id),
                            actorPersonId: null
                        });
                    })
                )
                .pipe(Effect.flip);
            expect(failure._tag).toBe('EffectDrizzleQueryError');
        })
    );

    it.effect('logs the defect type and action id without the error message', () =>
        recordTelegram(function* () {
            const proposals = yield* ProposalService;
            const actions = yield* ActionService;
            const decisions = yield* DecisionService.make.pipe(
                Effect.provideService(ActionService, { ...actions, run: () => Effect.die(new TypeError('private detail')) })
            );
            const { communityId } = yield* seedCommunity(seedConfig('action-defect'));
            const actionId = yield* proposals.propose({
                communityId,
                tgUserId: admin,
                action: { _tag: 'create_person', displayName: 'Player' },
                summary: 'private summary'
            });
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const outcome = yield* decisions
                .decide({ actionId, tgUserId: admin, confirm: true, context: contextFor(null) })
                .pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));

            expect(outcome).toMatchObject({ _tag: 'failed', failure: { code: 'unexpected' } });
            expect(JSON.stringify(logs)).not.toContain('private detail');
            expect(logs.flat()).toEqual(['action_failed', expect.stringContaining('defect TypeError'), { actionId, code: 'unexpected' }]);
        })
    );

    it.effect('reports a failed action and expires stale ones', () =>
        recordTelegram(function* () {
            const proposalService = yield* ProposalService;
            const decisionService = yield* DecisionService;

            const { communityId } = yield* seedCommunity(seedConfig('actions-fail-fc'));
            yield* linkGroup(communityId, { chatId: -100 });
            const db = yield* DbService;
            const unlinked: typeof ActionSchema.Type = {
                _tag: 'create_session',
                localDate: '2026-12-05',
                localTime: '10:00',
                venueId: null,
                capacityMax: null,
                title: null,
                announce: true
            };
            const create = yield* proposalService.propose({ communityId, tgUserId: admin, action: unlinked, summary: 'create' });
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const notCreated = yield* decisionService
                .decide({
                    actionId: create,
                    tgUserId: admin,
                    confirm: true,
                    context: contextFor(null)
                })
                .pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            expect(logs.flat()).toEqual([
                'action_failed',
                expect.stringContaining('ActionFailedError no_group'),
                { actionId: create, code: 'no_group' }
            ]);
            const sessions = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const announce: typeof ActionSchema.Type = {
                _tag: 'announce_session',
                sessionId: testId.session('00000000-0000-7000-8000-000000000000')
            };
            const failing = yield* proposalService.propose({ communityId, tgUserId: admin, action: announce, summary: 'announce' });
            const stale = yield* proposalService.propose({
                communityId,
                tgUserId: admin,
                action: announce,
                summary: 'stale',
                now: new Date('2026-01-01T00:00:00Z')
            });
            const rejected = yield* proposalService.propose({ communityId, tgUserId: admin, action: announce, summary: 'rejected' });

            const failed = yield* decisionService.decide({ actionId: failing, tgUserId: admin, confirm: true, context: contextFor(null) });
            const expired = yield* decisionService.decide({
                actionId: stale,
                tgUserId: admin,
                confirm: true,
                context: contextFor(null),
                now: new Date('2026-06-01T00:00:00Z')
            });
            const lateTap = yield* decisionService.decide({ actionId: stale, tgUserId: admin, confirm: true, context: contextFor(null) });
            const declined = yield* decisionService.decide({
                actionId: rejected,
                tgUserId: admin,
                confirm: false,
                context: contextFor(null)
            });

            expect(notCreated).toMatchObject({ _tag: 'failed', failure: { code: 'no_group' } });
            expect(sessions).toEqual([]);
            expect(failed).toMatchObject({ _tag: 'failed' });
            expect([expired._tag, lateTap._tag]).toEqual(['expired', 'expired']);
            expect(declined._tag).toBe('rejected');
        })
    );

    it.effect('fails a proposal it cannot read once, with a code, and still lets the admin reject one', () =>
        recordTelegram(function* () {
            const decisionService = yield* DecisionService;

            const { communityId } = yield* seedCommunity(seedConfig('actions-unreadable-fc'));
            yield* linkGroup(communityId, { chatId: -100 });
            const db = yield* DbService;
            const row = {
                communityId,
                requestedByTgUserId: admin,
                kind: 'create_session',
                payload: { _tag: 'create_session', localDate: 7 },
                summary: 'old',
                expiresAt: new Date('2036-01-01T00:00:00Z')
            };
            const ids = (yield* db.insert(pendingAction).values([row, row]).returning({ id: pendingAction.id })).map(({ id }) => id);
            const confirmId = requiredId(ids[0]);
            const rejectId = requiredId(ids[1]);
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const decide = (actionId: ActionIdType, confirm: boolean) =>
                decisionService
                    .decide({ actionId, tgUserId: admin, confirm, context: contextFor(null) })
                    .pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const failed = yield* decide(confirmId, true);
            const again = yield* decide(confirmId, true);
            const rejected = yield* decide(rejectId, false);
            expect(logs.flat()).toEqual([
                'action_payload_invalid',
                { actionId: confirmId },
                'action_payload_invalid',
                { actionId: rejectId }
            ]);
            const [stored] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, confirmId));

            expect(failed).toMatchObject({ _tag: 'failed', summary: 'old', failure: { code: 'unexpected' } });
            expect(stored).toMatchObject({ status: 'failed', result: { failure: { code: 'unexpected' } } });
            expect(again._tag).toBe('missing');
            expect(rejected._tag).toBe('rejected');
        })
    );

    it.effect('refuses to merge two records that played one game, and merges them once they share none', () =>
        recordTelegram(function* () {
            const personMergeService = yield* PersonMergeService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('merge-fc'));
            yield* linkGroup(communityId, { chatId: -100 });
            const [nickname, fullName] = yield* db
                .insert(person)
                .values([{ displayName: 'Ваня' }, { displayName: 'Іван Петренко' }])
                .returning({ id: person.id });
            const nicknameId = requiredId(nickname?.id);
            const fullNameId = requiredId(fullName?.id);
            const sessionIds = yield* Effect.all(
                Array.from(['2026-11-01', '2026-11-02'], localDate =>
                    sessionService.create({
                        communityId,
                        timezone: 'Europe/Vienna',
                        localDate,
                        localTime: '19:00',
                        venueId: null,
                        capacityMax: null,
                        title: null,
                        actorPersonId: null
                    })
                ),
                { concurrency: 1 }
            );
            yield* db.insert(attendance).values([
                { sessionId: requiredId(sessionIds[0]), personId: nicknameId, outcome: AttendanceOutcomeEnum.ATTENDED },
                { sessionId: requiredId(sessionIds[1]), personId: nicknameId, outcome: AttendanceOutcomeEnum.ATTENDED },
                { sessionId: requiredId(sessionIds[1]), personId: fullNameId, outcome: AttendanceOutcomeEnum.ATTENDED }
            ]);

            const merge = personMergeService.merge({
                communityId,
                fromPersonId: nicknameId,
                intoPersonId: fullNameId,
                actorPersonId: null
            });
            const refused = yield* Effect.flip(merge);
            const untouched = yield* db.select().from(attendance).where(eq(attendance.personId, nicknameId));
            yield* db
                .delete(attendance)
                .where(and(eq(attendance.personId, fullNameId), eq(attendance.sessionId, requiredId(sessionIds[1]))));
            yield* merge;
            const games = yield* db.select().from(attendance).where(eq(attendance.personId, fullNameId));
            const [tombstone] = yield* db.select().from(person).where(eq(person.id, nicknameId));

            expect(refused._tag).toBe('ActionFailedError');
            expect(untouched).toHaveLength(2);
            expect(games).toHaveLength(2);
            expect(tombstone?.mergedIntoPersonId).toBe(fullNameId);
        })
    );

    it.effect('refuses former admins, other communities and games that are over', () =>
        recordTelegram(function* () {
            const proposalService = yield* ProposalService;
            const decisionService = yield* DecisionService;

            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const own = yield* seedCommunity(seedConfig('scope-own-fc'));
            const foreign = yield* seedCommunity(seedConfig('scope-foreign-fc'));
            const game = (communityId: CommunityIdType) =>
                sessionService.create({
                    communityId,
                    timezone: 'Europe/Vienna',
                    localDate: '2026-11-03',
                    localTime: '19:00',
                    venueId: null,
                    capacityMax: null,
                    title: null,
                    actorPersonId: null
                });
            const ownId = yield* game(own.communityId);
            const foreignId = yield* game(foreign.communityId);
            const decide = Effect.fn('test.decide')(function* (sessionId: SessionIdType, tgUserId: bigint) {
                const action: typeof ActionSchema.Type = {
                    _tag: 'cancel_session',
                    sessionId,
                    reason: CancelReasonEnum.WEATHER,
                    notify: false
                };
                const actionId = yield* proposalService.propose({ communityId: own.communityId, tgUserId, action, summary: 'cancel' });

                return yield* decisionService.decide({ actionId, tgUserId, confirm: true, context: contextFor(null) });
            });
            const formerAdmin = yield* decide(ownId, 7n);
            const otherCommunity = yield* decide(foreignId, admin);
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, ownId));
            const over = yield* decide(ownId, admin);
            const statuses = yield* db.select({ status: session.status }).from(session).where(eq(session.id, foreignId));

            expect(formerAdmin).toMatchObject({ _tag: 'failed', failure: { code: 'not_admin' } });
            expect(otherCommunity).toMatchObject({ _tag: 'failed' });
            expect(over).toMatchObject({ _tag: 'failed', failure: { code: 'game_over' } });
            expect(statuses).toEqual([{ status: 'open' }]);
        })
    );

    it.effect('refuses to merge two people who signed up for the same game', () =>
        recordTelegram(function* () {
            const personMergeService = yield* PersonMergeService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('merge-signup-fc'));
            yield* linkGroup(communityId, { chatId: -100 });
            const people = yield* db
                .insert(person)
                .values([{ displayName: 'One' }, { displayName: 'Two' }])
                .returning({ id: person.id });
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-11-04',
                localTime: '19:00',
                venueId: null,
                capacityMax: null,
                title: null,
                actorPersonId: null
            });
            yield* db.insert(signup).values(people.map(({ id }) => ({ sessionId, personId: id, status: SignupStatusEnum.IN })));
            const [from, into] = people;
            const error = yield* Effect.flip(
                personMergeService.merge({
                    communityId,
                    fromPersonId: requiredId(from?.id),
                    intoPersonId: requiredId(into?.id),
                    actorPersonId: null
                })
            );

            expect(error._tag).toBe('ActionFailedError');
        })
    );
});

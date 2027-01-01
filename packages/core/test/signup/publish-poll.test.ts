import { expect, layer } from '@effect/vitest';
import {
    type PersonIdType,
    type ActionIdType,
    type CommunityIdType,
    type ActionSchema,
    LocaleEnum,
    MembershipStatusEnum,
    SessionStatusEnum,
    SignupStatusEnum
} from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, messageRef, pendingAction, session, signup, team, teamMember, telegramPoll, PendingActionStatusEnum } from '@rondo/db';
import { refusal, makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

import {
    NoticePreviewService,
    ProposalService,
    DecisionService,
    ActionSummaryService,
    TelegramAccountService,
    SessionService,
    TeamService
} from '../../src/index.ts';
import { PollService } from '../../src/signup/service/poll.service.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig } from '../../src/testing.ts';
import { ownerApproval } from '../@generic/constant/owner-approval.constant.ts';

const epoch = new Date(0);
const expiredAt = new Date(-66_000);
const admin = 42n;
const gameOf = (communityId: CommunityIdType) => ({
    communityId,
    timezone: 'Europe/Vienna',
    localDate: '2026-12-05',
    localTime: '10:00',
    venueId: null,
    capacityMax: null,
    title: null,
    actorPersonId: null
});
const createAction: typeof ActionSchema.Type = {
    _tag: 'create_session',
    localDate: '2026-12-05',
    localTime: '10:00',
    venueId: null,
    capacityMax: 16,
    title: null,
    announce: true
};

const publishing = Effect.fn('test.publishing')(function* (slug: string, chatId: number) {
    const decisionService = yield* DecisionService;
    const actionSummaryService = yield* ActionSummaryService;
    const proposalService = yield* ProposalService;

    const { communityId } = yield* seedCommunity(seedConfig(slug));
    yield* linkGroup(communityId, { chatId });
    const group = { chatId: BigInt(chatId), topicId: null };
    const decide = (actionId: ActionIdType) =>
        decisionService.decide({
            actionId,
            tgUserId: admin,
            confirm: true,
            context: id =>
                Effect.succeed({
                    communityId: id,
                    timezone: 'Europe/Vienna',
                    group: Option.some(group),
                    groupLocale: LocaleEnum.UK,
                    actorPersonId: null
                })
        });

    const confirm = Effect.fn('test.confirm')(function* (action: typeof ActionSchema.Type) {
        const db = yield* DbService;
        const summary = yield* actionSummaryService
            .describe(action, LocaleEnum.UK, communityId)
            .pipe(Effect.orElseSucceed(() => action._tag));
        const actionId = yield* proposalService.propose({ communityId, tgUserId: admin, action, summary });
        const outcome = yield* decide(actionId);
        const [stored] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

        return { actionId, outcome, status: stored?.status, result: stored?.result };
    });

    return { communityId, group, decide, confirm };
});

const reasonIn = (value: unknown): string => (Predicate.hasProperty(value, 'failure') ? JSON.stringify(value.failure) : '');

const gamesOf = Effect.fn('test.gamesOf')(function* (communityId: CommunityIdType) {
    const db = yield* DbService;

    return yield* db.select().from(session).where(eq(session.communityId, communityId));
});

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const countOfCalls = (method: string) => recorder.calls.filter(call => call.method === method).length;
    const failing = <Value, Failure, Requirements>(method: string, error: Error, effect: Effect.Effect<Value, Failure, Requirements>) =>
        Effect.sync(() => recorder.failures.set(method, error)).pipe(
            Effect.andThen(effect),
            Effect.ensuring(Effect.sync(() => recorder.failures.delete(method)))
        );

    return { recorder, countOfCalls, failing };
});

layer(CoreTestLayer, { timeout: 60_000 })('publishing a poll', it => {
    it.effect('leaves no game when Telegram refuses the poll', () =>
        record(function* ({ failing }) {
            const { communityId, confirm } = yield* publishing('publish-refused-fc', -101);
            const refused = refusal('sendPoll', 'Bad Request: not enough rights to send polls');
            const { outcome, status } = yield* failing('sendPoll', refused, confirm(createAction));

            expect(outcome._tag).toBe('failed');
            expect(reasonIn(outcome)).toBe('{"code":"telegram_refused"}');
            expect(status).toBe('failed');
            const savedGames = yield* gamesOf(communityId);
            expect(savedGames).toEqual([]);
        })
    );

    it.effect('reports an unknown result and never sends again', () =>
        record(function* ({ countOfCalls, failing }) {
            const { communityId, decide, confirm } = yield* publishing('publish-timeout-fc', -102);
            const before = countOfCalls('sendPoll');
            const timeout = new Error("Request to 'sendPoll' timed out after 10 seconds");
            const { actionId, outcome, status, result } = yield* failing('sendPoll', timeout, confirm(createAction));
            const again = yield* decide(actionId);

            expect(outcome._tag).toBe('failed');
            expect(reasonIn(outcome)).toContain('result_uncertain');
            expect(status).toBe('failed');
            expect(reasonIn(result)).toContain('result_uncertain');
            expect(again._tag).toBe('missing');
            expect(countOfCalls('sendPoll') - before).toBe(1);
            const savedGames = yield* gamesOf(communityId);
            expect(savedGames).toEqual([]);
        })
    );

    it.effect('closes the poll when a write after the send fails', () =>
        record(function* ({ recorder, failing }) {
            const pollService = yield* PollService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, group } = yield* publishing('publish-write-fc', -103);
            const publish = Effect.flip(
                pollService.publish({
                    communityId,
                    group,
                    approval: ownerApproval,
                    note: null,
                    approvedSummary: null,
                    prepare: sessionService.create(gameOf(communityId)),
                    settle: () => Effect.fail('the result was not written')
                })
            );
            const closed = yield* publish;
            const stopped = recorder.calls.at(-1);
            const left = yield* failing('stopPoll', new Error('no answer'), publish);
            const polls = yield* db.select().from(telegramPoll).where(eq(telegramPoll.chatId, group.chatId));
            const messages = yield* db.select().from(messageRef).where(eq(messageRef.chatId, group.chatId));

            expect(reasonIn(closed)).toContain('poll_unsaved_closed');
            expect(stopped?.method).toBe('stopPoll');
            expect(reasonIn(left)).toContain('poll_unsaved_open');
            const savedGames = yield* gamesOf(communityId);
            expect(savedGames).toEqual([]);
            expect([...polls, ...messages]).toEqual([]);
        })
    );

    it.effect('closes the sent poll after an interruption rolls back its receipt', () =>
        record(function* ({ recorder }) {
            const pollService = yield* PollService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, group } = yield* publishing('publish-interrupted', -104);
            const settling = yield* Deferred.make<number>();
            const before = recorder.calls.length;
            const fiber = yield* Effect.forkChild(
                pollService.publish({
                    communityId,
                    group,
                    approval: ownerApproval,
                    note: null,
                    approvedSummary: null,
                    prepare: sessionService.create(gameOf(communityId)),
                    settle: ({ messageId }) => Deferred.succeed(settling, messageId).pipe(Effect.andThen(Effect.never))
                })
            );
            const messageId = yield* Deferred.await(settling);
            yield* Fiber.interrupt(fiber);

            const interrupted = yield* Fiber.await(fiber);
            expect(Exit.hasInterrupts(interrupted)).toBe(true);
            expect(recorder.calls.slice(before)).toMatchObject([
                { method: 'sendPoll' },
                { method: 'stopPoll', payload: { chat_id: Number(group.chatId), message_id: messageId } }
            ]);
            const savedGames = yield* gamesOf(communityId);
            expect(savedGames).toEqual([]);
            const polls = yield* db
                .select()
                .from(telegramPoll)
                .where(and(eq(telegramPoll.chatId, group.chatId), eq(telegramPoll.messageId, messageId)));
            expect(polls).toEqual([]);
        })
    );

    it.effect('refuses a game that is over and a poll that is too long before anything is sent', () =>
        record(function* ({ countOfCalls }) {
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, confirm } = yield* publishing('publish-early-fc', -105);
            const sessionId = yield* sessionService.create(gameOf(communityId));
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            const before = countOfCalls('sendPoll');
            const over = yield* confirm({ _tag: 'announce_session', sessionId });
            const long = yield* confirm({ ...createAction, note: 'x'.repeat(300) });

            expect(over.outcome).toMatchObject({ _tag: 'failed', failure: { code: 'game_over' } });
            expect(long.outcome._tag).toBe('failed');
            expect(reasonIn(long.outcome)).toContain('300');
            expect(countOfCalls('sendPoll')).toBe(before);
            const savedGames = yield* gamesOf(communityId);
            expect(savedGames).toHaveLength(1);
        })
    );

    it.effect('sends a card notice only to the previewed audience with the previewed text', () =>
        record(function* ({ countOfCalls, recorder }) {
            const noticePreviewService = yield* NoticePreviewService;

            const sessionService = yield* SessionService;

            const { communityId, group, confirm } = yield* publishing('publish-notice-fc', -106);
            const sessionId = yield* sessionService.create(gameOf(communityId));
            const context = {
                communityId,
                timezone: 'Europe/Vienna',
                group: Option.some(group),
                groupLocale: LocaleEnum.UK,
                actorPersonId: null
            };
            const change: typeof ActionSchema.Type = { _tag: 'update_session', sessionId, localTime: '11:30', notify: true };
            const preview = yield* noticePreviewService.noticeOf(change, context);
            const before = countOfCalls('sendMessage');
            const elsewhere = yield* confirm({
                ...change,
                preview: { ...preview, targets: [{ chatId: '-555', topicId: null }] }
            });
            const otherTopic = yield* confirm({
                ...change,
                preview: { ...preview, targets: preview.targets.map(target => ({ ...target, topicId: 9 })) }
            });
            const reworded = yield* confirm({ ...change, preview: { ...preview, html: `${preview.html} ` } });
            const refusedCount = countOfCalls('sendMessage') - before;
            const exact = yield* confirm({ ...change, preview });

            expect(reasonIn(elsewhere.outcome)).toContain('preview_changed');
            expect(reasonIn(otherTopic.outcome)).toContain('preview_changed');
            expect(reasonIn(reworded.outcome)).toContain('preview_changed');
            expect(refusedCount).toBe(0);
            expect(exact.outcome._tag).toBe('done');
            expect(recorder.calls.findLast(call => call.method === 'sendMessage')?.payload.text).toBe(preview.html);
        })
    );

    it.effect('checks the kickoff under the game lock right before the poll is sent', () =>
        record(function* ({ countOfCalls }) {
            const pollService = yield* PollService;
            const sessionService = yield* SessionService;

            const { communityId, group } = yield* publishing('publish-kickoff-fc', -107);
            const before = countOfCalls('sendPoll');
            const late = yield* pollService
                .publish({
                    communityId,
                    group,
                    approval: ownerApproval,
                    note: null,
                    approvedSummary: null,
                    prepare: sessionService.create({ ...gameOf(communityId), localDate: '1969-12-30' }),
                    settle: () => Effect.void
                })
                .pipe(Effect.flip);

            expect(reasonIn(late)).toContain('time_passed');
            expect(countOfCalls('sendPoll')).toBe(before);
        })
    );

    it.effect('posts one poll per game and only the poll the admin saw', () =>
        record(function* ({ countOfCalls }) {
            const actionSummaryService = yield* ActionSummaryService;
            const proposalService = yield* ProposalService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, decide, confirm } = yield* publishing('publish-once-fc', -108);
            const sessionId = yield* sessionService.create(gameOf(communityId));
            const announce: typeof ActionSchema.Type = { _tag: 'announce_session', sessionId };
            const summary = yield* actionSummaryService.describe(announce, LocaleEnum.UK, communityId);
            const actionId = yield* proposalService.propose({ communityId, tgUserId: admin, action: announce, summary });
            const before = countOfCalls('sendPoll');
            const shorter = yield* proposalService.propose({
                communityId,
                tgUserId: admin,
                action: announce,
                summary: summary.replace('\n\n', '\n\nMore\n\n')
            });
            const prefixed = yield* decide(shorter);
            yield* db.update(session).set({ capacityMin: 9, capacityMax: 9 }).where(eq(session.id, sessionId));
            const changed = yield* decide(actionId);
            const sentChanged = countOfCalls('sendPoll') - before;
            const first = yield* confirm(announce);
            const second = yield* confirm(announce);

            expect(reasonIn(prefixed)).toContain('preview_changed');
            expect(reasonIn(changed)).toContain('preview_changed');
            expect(sentChanged).toBe(0);
            expect(first.outcome._tag).toBe('done');
            expect(reasonIn(second.outcome)).toContain('poll_open');
            expect(countOfCalls('sendPoll') - before).toBe(1);
        })
    );

    it.effect('reports an abandoned poll claim without resending or removing the saved game', () =>
        record(function* ({ countOfCalls }) {
            const db = yield* DbService;
            const { communityId, group, confirm } = yield* publishing('abandoned-fc', -119);
            const sessionId = yield* (yield* SessionService).create(gameOf(communityId));
            yield* db.insert(telegramPoll).values({
                sessionId,
                chatId: group.chatId,
                pollId: 'abandoned',
                messageId: 0,
                options: ['in', 'out'],
                createdAt: expiredAt
            });
            const before = countOfCalls('sendPoll');
            const { outcome } = yield* confirm({ _tag: 'announce_session', sessionId });
            expect(reasonIn(outcome)).toContain('result_uncertain');
            expect(countOfCalls('sendPoll')).toBe(before);
            expect(yield* gamesOf(communityId)).toHaveLength(1);
            expect(yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId))).toEqual([]);
        })
    );

    it.effect('keeps the poll open when the lost commit was saved', () =>
        record(function* ({ countOfCalls }) {
            const pollService = yield* PollService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, group, confirm } = yield* publishing('publish-commit-fc', -109);
            const sessionId = yield* sessionService.create(gameOf(communityId));
            const before = countOfCalls('stopPoll');
            const last = yield* confirm({ ...createAction, localTime: '11:00' });
            const messageId = Predicate.hasProperty(last.result, 'messageId') ? Number(last.result.messageId) + 3 : 0;
            const closedAt = yield* DateTime.nowAsDate;
            yield* db.insert(telegramPoll).values({
                pollId: 'committed',
                chatId: group.chatId,
                messageId,
                sessionId,
                closedAt,
                options: ['in', 'out']
            });
            const result = yield* pollService.publish({
                communityId,
                group,
                approval: ownerApproval,
                note: null,
                approvedSummary: null,
                prepare: sessionId,
                settle: () => Effect.fail('the connection dropped')
            });

            expect(result).toEqual({ sessionId, messageId });
            expect(countOfCalls('stopPoll')).toBe(before);
        })
    );

    it.effect('edits the posted teams and keeps them when Telegram refuses the edit, never posting a second line-up', () =>
        record(function* ({ countOfCalls, failing }) {
            const teamService = yield* TeamService;
            const telegramAccountService = yield* TelegramAccountService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, group, confirm } = yield* publishing('publish-teams-fc', -110);
            const sessionId = yield* sessionService.create(gameOf(communityId));
            const players = yield* Effect.all(
                Array.from([1, 2, 3, 4], index =>
                    telegramAccountService.syncMember(
                        communityId,
                        { id: BigInt(7100 + index), firstName: `Team${index}` },
                        MembershipStatusEnum.ACTIVE
                    )
                ),
                { concurrency: 1 }
            );
            yield* db.insert(signup).values(players.map(personId => ({ sessionId, personId, status: SignupStatusEnum.IN })));
            const teamsOf = (order: readonly PersonIdType[]) =>
                teamService.propose({
                    communityId,
                    sessionId,
                    teams: [order.slice(0, 2), order.slice(2)].map((members, index) => ({
                        ordinal: index + 1,
                        players: members.map(personId => ({ personId, displayName: '', isGk: false }))
                    })),
                    teamCount: 2,
                    locale: LocaleEnum.UK,
                    privateChatId: null,
                    fallback: Option.some(group),
                    actorPersonId: null
                });
            const membersOf = () =>
                db
                    .select({ personId: teamMember.personId, ordinal: team.ordinal })
                    .from(teamMember)
                    .innerJoin(team, eq(team.id, teamMember.teamId))
                    .where(eq(teamMember.sessionId, sessionId))
                    .orderBy(teamMember.personId);
            const sends = countOfCalls('sendMessage');
            const originalTeams = yield* teamsOf(players);
            yield* confirm(originalTeams);
            const swapped = [requiredId(players[2]), requiredId(players[1]), requiredId(players[0]), requiredId(players[3])];
            const changedTeams = yield* teamsOf(swapped);
            const edited = yield* confirm(changedTeams);
            const afterEdit = yield* membersOf();
            const refused = refusal('editMessageText', 'Bad Request: message to edit not found');
            const back = yield* teamsOf(players);
            const { outcome } = yield* failing('editMessageText', refused, confirm(back));

            expect(countOfCalls('sendMessage') - sends).toBe(1);
            expect(edited.outcome._tag).toBe('done');
            expect(outcome._tag).toBe('failed');
            expect(reasonIn(outcome)).toContain('message_gone');
            const afterRefusal = yield* membersOf();
            expect(afterRefusal).toEqual(afterEdit);
            expect(afterEdit.find(row => row.personId === players[2])?.ordinal).toBe(1);
        })
    );

    it.effect('keeps the poll when it cannot be pinned', () =>
        record(function* ({ failing }) {
            const db = yield* DbService;
            const { communityId, confirm } = yield* publishing('publish-pin-fc', -111);
            const refused = refusal('pinChatMessage', 'Bad Request: not enough rights to manage pinned messages in the chat');
            const { outcome, status, result } = yield* failing('pinChatMessage', refused, confirm(createAction));
            const [game] = yield* gamesOf(communityId);
            const [poll] = yield* db
                .select()
                .from(telegramPoll)
                .where(eq(telegramPoll.sessionId, requiredId(game?.id)));

            expect(outcome._tag).toBe('done');
            expect(status).toBe('confirmed');
            expect(result).toEqual({ sessionId: game?.id, messageId: poll?.messageId, pollId: poll?.pollId });
            expect(poll?.options).toEqual(['in', 'out']);
        })
    );

    it.effect('reports a confirmation that was cut off instead of running it again', () =>
        record(function* () {
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const { communityId, decide } = yield* publishing('publish-cut-fc', -112);
            const actionId = yield* proposalService.propose({ communityId, tgUserId: admin, action: createAction, summary: 'create' });
            yield* db
                .update(pendingAction)
                .set({ status: PendingActionStatusEnum.CONFIRMED, decidedAt: epoch })
                .where(eq(pendingAction.id, actionId));
            const running = yield* decide(actionId);
            yield* db.update(pendingAction).set({ decidedAt: expiredAt }).where(eq(pendingAction.id, actionId));
            const outcome = yield* decide(actionId);
            const [stored] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

            expect(running._tag).toBe('missing');
            expect(outcome._tag).toBe('failed');
            expect(reasonIn(outcome)).toContain('result_uncertain');
            expect(stored?.status).toBe('failed');
            const savedGames = yield* gamesOf(communityId);
            expect(savedGames).toEqual([]);
        })
    );
});

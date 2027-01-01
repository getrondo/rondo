import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    type SessionIdType,
    type CommunityIdType,
    SessionStatusEnum,
    AliasResolutionEnum,
    RecordSourceEnum,
    resolveLocale
} from '@rondo/contracts';
import {
    PostDeliveryService,
    PollAudienceService,
    CommunityService,
    ActionFailedError,
    SquadService,
    SessionService,
    refusedAsNone,
    GamePostService,
    GameRecordService,
    digestOf,
    type SessionViewInterface,
    PlayerListService,
    gameDurationMinutes,
    addMillis
} from '@rondo/core';
import {
    AttendanceOutcomeEnum,
    community,
    DbService,
    EntryResolutionEnum,
    gamePost,
    person,
    session,
    GamePostKindEnum,
    LineupDeliveryStatusEnum
} from '@rondo/db';
import { sql, and, eq, isNull, lte, inArray, gt, or, isNotNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';
import { postScreenIn } from '../screen/post-screen-in.screen.ts';
import { recordPost } from '../screen/record-post.screen.ts';
import { memoryLine } from '../util/memory-line.util.ts';

const askForMs = 18 * 60 * 60_000;

// A manual decision resolves that appearance even if the same nickname is still open elsewhere
const knownPlayers = sql`(${session.source} <> ${RecordSourceEnum.IMPORT} or not exists (
    select 1 from play.lineup_entry e left join identity.person_alias a on a.id = e.alias_id
    where e.session_id = ${session.id} and not e.is_guest and (e.person_id is null or (
        e.resolved_by <> ${EntryResolutionEnum.MANUAL} and (
            (e.resolved_by = ${EntryResolutionEnum.ALIAS} and e.alias_id is null) or
            (e.alias_id is not null and (a.community_id <> ${session.communityId} or
                a.resolution not in (${AliasResolutionEnum.CONFIRMED}, ${AliasResolutionEnum.VOTE})))
        )
    ))
))`;

export class RecordPostService extends Context.Service<RecordPostService>()('@rondo/bot/RecordPostService', {
    make: Effect.gen(function* () {
        const posts = yield* GamePostService;
        const postDeliveryService = yield* PostDeliveryService;
        const pollAudienceService = yield* PollAudienceService;
        const communityService = yield* CommunityService;
        const squadService = yield* SquadService;
        const sessionService = yield* SessionService;
        const db = yield* DbService;
        const gameRecordService = yield* GameRecordService;
        const playerLists = yield* PlayerListService;
        const { tellApprover } = yield* AdminNoticeService;
        // The group that has the post or may have it, else the one that got the poll of this game, otherwise the main one
        const postTargetOf = Effect.fn('RecordPostService.postTargetOf')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType
        ) {
            const linked = yield* communityService.linkedChatsOf(communityId);
            const row = yield* postDeliveryService.rowOf(sessionId);
            const holder = row?.status === LineupDeliveryStatusEnum.REFUSED ? null : linked.find(({ chatId }) => chatId === row?.chatId);

            if (isDefined(row) && isDefined(holder)) {
                return { ...holder, topicId: row.topicId };
            }

            const chats = linked.filter(({ isPosting }) => isPosting);
            const polled = yield* pollAudienceService.audience(sessionId);
            const audience = new Set(polled.map(({ chatId }) => chatId));
            const main = yield* communityService.mainGroupOf(communityId);
            const own = chats.find(({ chatId }) => audience.has(chatId));
            const target = own ?? chats.find(({ chatId }) => Option.exists(main, group => group.chatId === chatId));

            return isDefined(target) ? target : yield* ActionFailedError.make({ failure: { code: 'no_group' } });
        });

        const nearest = Effect.fn('RecordPostService.nearest')(function* (game: SessionViewInterface, choice?: string) {
            const now = yield* DateTime.nowAsDate;
            const month = sql<string>`${community.id}::text || '/' || to_char(${now.toISOString()}::timestamptz at time zone ${community.timezone}, 'YYYY-MM')`;
            // Postgres clamps 29 February to the last day of the previous February
            const anniversary = sql`(${game.localDate}::date - interval '1 year')::date`;
            const candidate = and(
                eq(session.communityId, community.id),
                eq(session.status, SessionStatusEnum.PLAYED),
                isNull(session.reviewReason),
                sql`${session.localDate} between ${anniversary} - 7 and ${anniversary} + 7`,
                sql`${session.activityId} = (select activity_id from scheduling.session where id = ${game.id}::uuid)`,
                sql`(exists (select 1 from play.game_entry where session_id = ${session.id})
                    or exists (select 1 from play.team where session_id = ${session.id} and rank = 1))`,
                knownPlayers
            );
            // Keep the month even if the last eligible result disappeared since preview
            const rows = yield* db
                .select({ id: session.id, month, locale: community.defaultLocale })
                .from(community)
                .leftJoin(session, choice === '-' ? sql`false` : candidate)
                .where(
                    and(
                        eq(community.id, game.communityId),
                        sql`not exists (select 1 from ${gamePost} where ${gamePost.memoryMonth} = ${month})`
                    )
                )
                .orderBy(sql`abs(${session.localDate} - ${anniversary})`, session.localDate, session.startsAt, session.id);

            const [free] = rows;
            if (!isDefined(free)) {
                return null;
            }
            const omitted = { month: free.month, line: null };
            for (const { id } of rows) {
                if (!isDefined(id)) {
                    return omitted;
                }
                const view = yield* gameRecordService.load(id).pipe(Effect.catchTag('ActionFailedError', () => Effect.succeed(null)));
                if (!isDefined(view)) {
                    continue;
                }
                const line = memoryLine(resolveLocale(free.locale), view);
                if (!isDefined(line)) {
                    continue;
                }
                // A late joiner may appear only in the score sheet. Totals include every credited scorer
                const assists = view.record.matches.flatMap(match => match.goals.map(goal => goal.assistId)).filter(isDefined);
                const ids = [...view.players.map(player => player.personId), ...view.record.totals.keys(), ...assists];
                const participants = sql`${person.id} in (
                    select unnest(${sql.param(ids)}::uuid[])
                    union all select person_id from play.team_member where session_id = ${id}::uuid
                    union all select person_id from play.lineup_entry where session_id = ${id}::uuid
                    union all select person_id from scheduling.attendance where session_id = ${id}::uuid
                        and outcome in (${AttendanceOutcomeEnum.ATTENDED}, ${AttendanceOutcomeEnum.LATE}, ${AttendanceOutcomeEnum.LEFT_EARLY})
                )`;
                const blocked = yield* db.$count(
                    person,
                    and(participants, or(eq(person.allowMemories, false), isNotNull(person.anonymizedAt)))
                );
                if (blocked === 0) {
                    const token = digestOf([game.id, id, line]);

                    return isDefined(choice) && choice !== token ? omitted : { month: free.month, line, token };
                }
            }

            return omitted;
        });

        const previewMemory = (game: SessionViewInterface) =>
            nearest(game).pipe(
                Effect.catchCause(cause => Effect.logWarning('memory_lookup_failed', failureDetails(cause)).pipe(Effect.as(null)))
            );

        const offerPost = Effect.fn('RecordPostService.offerPost')(function* (game: {
            readonly id: SessionIdType;
            readonly communityId: CommunityIdType;
        }) {
            const target = yield* postTargetOf(game.communityId, game.id).pipe(refusedAsNone);

            if (Option.isNone(target) || (yield* squadService.storedTeams(game.id)).length < 2) {
                return;
            }

            const asked = yield* db.insert(gamePost).values({ sessionId: game.id }).onConflictDoNothing().returning();

            if (isNotEmptyArray(asked)) {
                const shown = yield* sessionService.require(game.communityId, game.id);
                const memory = yield* previewMemory(shown);
                yield* tellApprover(game.communityId, locale =>
                    postScreenIn({ user: { locale }, game: shown, target: target.value, state: 'none', memory })
                );
            }
        });

        const renderRecord = Effect.fn('RecordPostService.renderRecord')(function* (sessionId: SessionIdType, now: Date) {
            const view = yield* gameRecordService.load(sessionId);
            const locale = yield* communityService.groupLocaleOf(view.game.communityId);
            const end = view.game.endsAt ?? addMillis(view.game.startsAt, gameDurationMinutes * 60_000);
            const finished = now >= end;

            return { communityId: view.game.communityId, content: recordPost(locale, view, finished), refreshAt: finished ? null : end };
        });

        const refreshPost = Effect.fn('RecordPostService.refreshPost')(function* (sessionId: SessionIdType, deadline?: Date) {
            yield* postDeliveryService.posts(GamePostKindEnum.RECORD, renderRecord).refreshPost(sessionId, deadline);
        });

        // Repairs a post whose last edit did not reach Telegram
        const repairPosts = Effect.fn('RecordPostService.repairPosts')(function* (now: Date) {
            const outdated = yield* posts.dueForRepair(now);
            const startedAt = yield* DateTime.nowAsDate;
            const deadline = addMillis(startedAt, 20_000);
            yield* Effect.all(
                Array.from(outdated, ({ sessionId, kind }) =>
                    Effect.gen(function* () {
                        const refresh = kind === GamePostKindEnum.LIST ? playerLists.refreshPost : refreshPost;
                        yield* refresh(sessionId, deadline).pipe(
                            Effect.catchTag('ActionFailedError', error =>
                                Effect.logWarning('record_repair_failed', failureDetails(error), { sessionId, code: error.failure.code })
                            )
                        );
                    })
                ),
                { concurrency: 1, discard: true }
            );
        });

        // Asks the approver once per game
        const offerPosts = Effect.fn('RecordPostService.offerPosts')(function* (now: Date) {
            const endsAt = sql<Date>`coalesce(${session.endsAt},${session.startsAt} + ${gameDurationMinutes} * interval '1 minute')`;
            const ended = yield* db
                .select({ id: session.id, communityId: session.communityId })
                .from(session)
                .leftJoin(gamePost, and(eq(gamePost.sessionId, session.id), eq(gamePost.kind, GamePostKindEnum.RECORD)))
                .where(
                    and(
                        isNull(gamePost.sessionId),
                        inArray(session.status, [
                            SessionStatusEnum.OPEN,
                            SessionStatusEnum.FULL,
                            SessionStatusEnum.LOCKED,
                            SessionStatusEnum.PLAYED
                        ]),
                        gt(endsAt, addMillis(now, -askForMs).toISOString()),
                        lte(endsAt, now.toISOString())
                    )
                )
                .limit(50);

            yield* Effect.all(
                Array.from(ended, game => offerPost(game)),
                { concurrency: 1, discard: true }
            );
        });

        return { postTargetOf, previewMemory, nearest, renderRecord, refreshPost, repairPosts, offerPosts };
    })
}) {
    static readonly layer = Layer.effect(RecordPostService, RecordPostService.make);
}

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, SessionStatusEnum } from '@rondo/contracts';
import {
    PostDeliveryService,
    PollAudienceService,
    CommunityService,
    ActionFailedError,
    SquadService,
    SessionService,
    refusedAsNone,
    GameRecordService,
    PlayerListService,
    gameDurationMinutes,
    addMillis
} from '@rondo/core';
import { DbService, gamePost, telegramChat, session, GamePostKindEnum, LineupDeliveryStatusEnum } from '@rondo/db';
import { sql, and, eq, isNotNull, or, isNull, lte, inArray, gt } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { BoardService } from '../../board/service/board.service.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';
import { postScreenIn } from '../screen/post-screen-in.screen.ts';
import { recordPost } from '../screen/record-post.screen.ts';

const askForMs = 18 * 60 * 60_000;

export class RecordPostService extends Context.Service<RecordPostService>()('@rondo/bot/RecordPostService', {
    make: Effect.gen(function* () {
        const postDeliveryService = yield* PostDeliveryService;
        const pollAudienceService = yield* PollAudienceService;
        const communityService = yield* CommunityService;
        const squadService = yield* SquadService;
        const sessionService = yield* SessionService;
        const db = yield* DbService;
        const gameRecordService = yield* GameRecordService;
        const playerLists = yield* PlayerListService;
        const { tellApprover } = yield* AdminNoticeService;
        const { boardLinkOf } = yield* BoardService;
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
                yield* tellApprover(game.communityId, locale =>
                    postScreenIn({ user: { locale }, game: shown, target: target.value, state: 'none' })
                );
            }
        });

        const renderRecord = Effect.fn('RecordPostService.renderRecord')(function* (sessionId: SessionIdType) {
            const view = yield* gameRecordService.load(sessionId);
            const locale = yield* communityService.groupLocaleOf(view.game.communityId);
            const boardLink = yield* boardLinkOf(sessionId);

            return { communityId: view.game.communityId, content: recordPost(locale, view, boardLink), refreshAt: null };
        });

        const refreshPost = Effect.fn('RecordPostService.refreshPost')(function* (sessionId: SessionIdType, deadline?: Date) {
            yield* postDeliveryService.posts(GamePostKindEnum.RECORD, renderRecord).refreshPost(sessionId, deadline);
        });

        // Repairs a post whose last edit did not reach Telegram
        const repairPosts = Effect.fn('RecordPostService.repairPosts')(function* (now: Date) {
            const outdated = yield* db
                .select({ sessionId: gamePost.sessionId, kind: gamePost.kind })
                .from(gamePost)
                // A group that is switched off waits until it is on again
                .innerJoin(telegramChat, and(eq(telegramChat.chatId, gamePost.chatId), eq(telegramChat.isPosting, true)))
                // However old the game is, because an erased player may stand on any post
                .where(
                    and(
                        eq(gamePost.status, LineupDeliveryStatusEnum.SENT),
                        isNotNull(gamePost.messageId),
                        or(isNull(gamePost.shown), lte(gamePost.refreshAt, now))
                    )
                )
                .orderBy(gamePost.updatedAt)
                .limit(20);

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

        return { postTargetOf, renderRecord, refreshPost, repairPosts, offerPosts };
    })
}) {
    static readonly layer = Layer.effect(RecordPostService, RecordPostService.make);
}

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type PollPostFactInterface, type DirectoryInterface, insertMany, chunks } from '@rondo/core';
import {
    requireStored,
    DbService,
    pollVote,
    session,
    importedPoll,
    telegramPoll,
    ingestRun,
    sourceRef,
    extraction,
    ImportedPollKindEnum,
    IngestSourceEnum,
    SourceRefKindEnum
} from '@rondo/db';
import { eq, and, inArray, ne } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { sourceOf } from '../../plan/util/source-of.util.ts';
import { maxRemovedShare } from '../constant/max-removed-share.constant.ts';
import { sessionEntity } from '../constant/session-entity.constant.ts';
import { ForeignPollError } from '../error/foreign-poll.error.ts';
import { TooManyRemovedGamesError } from '../error/too-many-removed-games.error.ts';

import type { PlannedSessionInterface } from '../../plan/interface/planned-session.interface.ts';
import type { LoadContextInterface } from '../interface/load-context.interface.ts';
import type { SourceRefIdType, SessionIdType } from '@rondo/contracts';

const firstPosts = (
    posts: readonly PollPostFactInterface[],
    pollIdByMessage: ReadonlyMap<number, string>
): Map<string, PollPostFactInterface> => {
    const first = new Map<string, PollPostFactInterface>();

    for (const post of posts.toSorted(
        (left, right) => left.postedAt.getTime() - right.postedAt.getTime() || left.messageId - right.messageId
    )) {
        const pollId = pollIdByMessage.get(post.messageId);

        if (isDefined(pollId) && !first.has(pollId)) {
            first.set(pollId, post);
        }
    }

    return first;
};

interface ProvenanceInput {
    readonly fileSha256: string;
    readonly sessionIds: readonly SessionIdType[];
    readonly stats: Record<string, unknown>;
}

const lineupConfidence = 0.95;

const cancellationConfidence = 0.75;

const referencesOf = (planned: PlannedSessionInterface, sessionId: SessionIdType) => [
    ...planned.pollMessageIds.map(messageId => ({ messageId, kind: SourceRefKindEnum.POLL, sessionId, confidence: planned.confidence })),
    ...(isDefined(planned.lineup)
        ? [{ messageId: planned.lineup.messageId, kind: SourceRefKindEnum.LINEUP, sessionId, confidence: lineupConfidence }]
        : []),
    ...(isDefined(planned.cancellationMessageId)
        ? [{ messageId: planned.cancellationMessageId, kind: SourceRefKindEnum.CANCEL, sessionId, confidence: cancellationConfidence }]
        : [])
];

export class HistoryRepository extends Context.Service<HistoryRepository>()('@rondo/ingest-telegram/HistoryRepository', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const insertVotes = Effect.fn('HistoryRepository.insertVotes')(function* (
            { communityId, config, plan, snapshot, allowRemoval }: LoadContextInterface,
            directory: DirectoryInterface,
            sessionIds: readonly SessionIdType[]
        ) {
            if (!isDefined(snapshot)) {
                return 0;
            }

            const pollSessions = (messageIdsOf: (index: number) => readonly number[]): Map<string, SessionIdType> =>
                new Map(
                    sessionIds.flatMap((sessionId, index) =>
                        messageIdsOf(index).flatMap(messageId => {
                            const pollId = snapshot.pollIdByMessage.get(messageId);

                            return isDefined(pollId) ? [[pollId, sessionId] as const] : [];
                        })
                    )
                );
            const participation = pollSessions(index => plan.sessions[index]?.pollMessageIds ?? []);
            const reserve = pollSessions(index => plan.sessions[index]?.reservePollMessageIds ?? []);
            const polls = [...firstPosts(plan.facts.pollPosts, snapshot.pollIdByMessage)].map(([pollId, post]) => {
                const otherKind = post.isReserve ? ImportedPollKindEnum.RESERVE : ImportedPollKindEnum.OTHER;

                return Object.assign(sourceOf(config.otherChats, post.messageId), {
                    pollId,
                    communityId,
                    sessionId: participation.get(pollId) ?? reserve.get(pollId) ?? null,
                    postedAt: post.postedAt,
                    kind: participation.has(pollId) ? ImportedPollKindEnum.PARTICIPATION : otherKind,
                    answers: post.answers
                });
            });
            const known = new Set(polls.map(({ pollId }) => pollId));
            const rows = snapshot.votes.flatMap(({ pollId, userId, choice, votedAt }) => {
                const tgUserId = BigInt(userId);

                return known.has(pollId) && directory.personIdByAccount.has(tgUserId)
                    ? [{ pollId, tgUserId, sessionId: participation.get(pollId) ?? null, choice, votedAt }]
                    : [];
            });

            const foreign = yield* db
                .selectDistinct({ pollId: pollVote.pollId })
                .from(pollVote)
                .innerJoin(session, eq(session.id, pollVote.sessionId))
                .where(and(inArray(pollVote.pollId, [...known]), ne(session.communityId, communityId)))
                .union(
                    db
                        .select({ pollId: importedPoll.pollId })
                        .from(importedPoll)
                        .where(and(inArray(importedPoll.pollId, [...known]), ne(importedPoll.communityId, communityId)))
                )
                .union(
                    db
                        .select({ pollId: telegramPoll.pollId })
                        .from(telegramPoll)
                        .innerJoin(session, eq(session.id, telegramPoll.sessionId))
                        .where(and(inArray(telegramPoll.pollId, [...known]), ne(session.communityId, communityId)))
                );

            if (isNotEmptyArray(foreign)) {
                return yield* ForeignPollError.make({ pollIds: foreign.map(({ pollId }) => pollId).toSorted() });
            }

            const stored = yield* db.$count(pollVote, inArray(pollVote.pollId, [...known]));

            if (allowRemoval !== true && rows.length < stored * (1 - maxRemovedShare)) {
                return yield* TooManyRemovedGamesError.make({ dates: [], imported: stored });
            }

            yield* insertMany([...known], batch => db.delete(pollVote).where(inArray(pollVote.pollId, batch)));
            yield* insertMany([...known], batch =>
                db.delete(importedPoll).where(and(inArray(importedPoll.pollId, batch), eq(importedPoll.communityId, communityId)))
            );
            yield* insertMany(polls, batch => db.insert(importedPoll).values(batch));
            yield* insertMany(rows, batch => db.insert(pollVote).values(batch).onConflictDoNothing());

            return rows.length;
        });

        const recordProvenance = Effect.fn('HistoryRepository.recordProvenance')(function* (
            { communityId, plan, config }: LoadContextInterface,
            { fileSha256, sessionIds, stats }: ProvenanceInput
        ) {
            yield* db.delete(ingestRun).where(eq(ingestRun.communityId, communityId));
            const finishedAt = yield* DateTime.nowAsDate;
            const [run] = yield* db
                .insert(ingestRun)
                .values({
                    communityId,
                    source: isNotEmptyArray(plan.facts.accounts) ? IngestSourceEnum.TELEGRAM_JSON : IngestSourceEnum.TELEGRAM_HTML,
                    fileSha256,
                    parserVersion: '2',
                    finishedAt,
                    stats
                })
                .returning({ id: ingestRun.id });
            const runId = yield* requireStored(run?.id);
            const refs = Arr.zipWith(plan.sessions, sessionIds, referencesOf).flat();
            const unique = [...new Map(refs.map(ref => [`${ref.messageId}|${ref.kind}`, ref])).values()];
            const sentAtById = new Map([
                ...plan.facts.pollPosts.map(post => [post.messageId, post.postedAt] as const),
                ...plan.facts.polls.map(poll => [poll.messageId, poll.postedAt] as const),
                ...plan.facts.lineups.map(lineup => [lineup.messageId, lineup.postedAt] as const),
                ...plan.facts.cancellations.map(cancellation => [cancellation.messageId, cancellation.postedAt] as const)
            ]);
            const sourceRefIds: SourceRefIdType[] = [];

            for (const batch of chunks(unique)) {
                const rows = yield* db
                    .insert(sourceRef)
                    .values(
                        batch.map(ref =>
                            Object.assign(sourceOf(config.otherChats, ref.messageId), {
                                runId,
                                communityId,
                                sentAt: sentAtById.get(ref.messageId) ?? DateTime.toDate(DateTime.makeUnsafe(0)),
                                kind: ref.kind
                            })
                        )
                    )
                    .returning({ id: sourceRef.id });
                const stored = yield* requireStored(rows.length === batch.length ? rows : null);
                sourceRefIds.push(...stored.map(row => row.id));
            }

            yield* insertMany(
                Arr.zipWith(unique, sourceRefIds, (ref, sourceRefId) => ({
                    sourceRefId,
                    entityType: sessionEntity,
                    entityId: ref.sessionId,
                    confidence: ref.confidence
                })),
                batch => db.insert(extraction).values(batch)
            );
        });

        return { insertVotes, recordProvenance };
    })
}) {
    static readonly layer = Layer.effect(HistoryRepository, HistoryRepository.make);
}

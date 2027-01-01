import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, RecordSourceEnum } from '@rondo/contracts';
import {
    addMillis,
    separateGamesMinutes,
    zonedToInstant,
    type DirectoryInterface,
    type EntryRowType,
    AliasService,
    RosterService,
    gameDurationMinutes,
    chunks,
    entriesOf,
    insertMany
} from '@rondo/core';
import { requireStored, DbService, session, lineupEntry, EntryResolutionEnum } from '@rondo/db';
import { sql, inArray } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { postIdIn } from '../../plan/util/post-id-in.util.ts';
import { sourceOf } from '../../plan/util/source-of.util.ts';
import { SessionRepository } from '../repository/session.repository.ts';
import { lookupId } from '../util/lookup-id.util.ts';

import { LiveChatService } from './live-chat.service.ts';

import type { PlannedSessionInterface } from '../../plan/interface/planned-session.interface.ts';
import type { LoadContextInterface } from '../interface/load-context.interface.ts';
import type { ReferenceIdsInterface } from '../interface/reference-ids.interface.ts';
import type { SessionContextInterface } from '../interface/session-context.interface.ts';
import type { SessionLineupInterface } from '../interface/session-lineup.interface.ts';

type Existing = Effect.Success<ReturnType<SessionRepository['Service']['existingSessions']>>;

const startOf = (planned: Pick<PlannedSessionInterface, 'localDate' | 'localTime'>, timeZone: string): Date => {
    const [year = 0, month = 1, day = 1] = planned.localDate.split('-').map(Number);
    const [hour = 19, minute = 0] = planned.localTime.split(':').map(Number);

    return zonedToInstant({ year, month, day, hour, minute }, timeZone);
};

const matchOf = (planned: PlannedSessionInterface, { otherChats, timeZone }: LoadContextInterface['config']) => {
    const isMainPost = (messageId: number | undefined): boolean =>
        isDefined(messageId) && !isDefined(sourceOf(otherChats, messageId).chatId);
    const times = planned.statedTimes.map(localTime => startOf({ localDate: planned.localDate, localTime }, timeZone).getTime());

    return {
        messageIds: [...planned.pollMessageIds, ...(isDefined(planned.lineup) ? [planned.lineup.messageId] : [])],
        isMain: isMainPost(planned.pollMessageIds[0]) || isMainPost(planned.lineup?.messageId),
        isNear: (startsAt: Date): boolean =>
            !isNotEmptyArray(times) || times.some(time => Math.abs(time - startsAt.getTime()) < separateGamesMinutes * 60_000)
    };
};

const matchPlannedSessions = (
    { plan, config }: LoadContextInterface,
    reference: ReferenceIdsInterface,
    { byMessage, byDay, edited, decided, ofOther }: Existing
) => {
    const planned = plan.sessions.map(item => ({
        key: `${item.localDate}|${reference.activityIdBySport.get(item.sport)}`,
        ...matchOf(item, config)
    }));
    const used = new Set<SessionIdType>();
    const take = <Row extends { readonly id: SessionIdType }>(candidates: readonly (Row | null | undefined)[]): Row | null => {
        const free = candidates.find(row => isDefined(row) && !used.has(row.id)) ?? null;
        if (isDefined(free)) {
            used.add(free.id);
        }

        return free;
    };
    const sameMessage = planned.map(({ messageIds }) => take(messageIds.map(id => byMessage.get(id))));

    return planned.map(({ key, isMain, isNear }, index) => {
        const near = (byDay.get(key) ?? []).filter(({ id, startsAt }) => (isMain && !ofOther.has(id)) || isNear(startsAt));
        const decidedGames = near.filter(({ id }) => decided.has(id));
        const sameDay = near.filter(({ id }) => !edited.has(id));
        const [only, ...others] = sameDay;
        const imported = sameDay.filter(row => row.source === RecordSourceEnum.IMPORT);

        return (
            sameMessage[index] ??
            take(decidedGames.length === 1 ? decidedGames : []) ??
            take(isNotEmptyArray(imported) || isNotEmptyArray(others) ? imported : [only])
        );
    });
};

const unassignedTeam = 0;

const gameKey = ({ startsAt, activityId }: Pick<typeof session.$inferSelect, 'startsAt' | 'activityId'>): string =>
    `${startsAt.getTime()}|${activityId}`;

const guestRequestEntries = ({ plan }: LoadContextInterface, directory: DirectoryInterface, games: readonly SessionLineupInterface[]) => {
    const gameByPoll = new Map(games.flatMap(game => game.pollMessageIds.map(messageId => [messageId, game] as const)));
    const positions = new Map<SessionIdType, number>();
    const entries: EntryRowType[] = [];
    let unassigned = 0;

    for (const { messageId, userId, replyTo, guests } of plan.facts.guestRequests) {
        const game = gameByPoll.get(replyTo ?? -1);
        const guestOfPersonId = directory.personIdByAccount.get(BigInt(userId));

        if (!isDefined(game) || !isDefined(guestOfPersonId)) {
            unassigned += 1;
        } else if (!isDefined(game.lineup)) {
            const first = positions.get(game.sessionId) ?? 0;
            positions.set(game.sessionId, first + guests);
            entries.push(
                ...Array.from({ length: guests }, (_, index) => ({
                    sessionId: game.sessionId,
                    messageId,
                    teamOrdinal: unassignedTeam,
                    position: first + index + 1,
                    tgUserId: BigInt(userId),
                    isGuest: true,
                    guestOfPersonId,
                    resolvedBy: EntryResolutionEnum.GUEST
                }))
            );
        }
    }

    return { entries, unassigned };
};

export class SessionImportService extends Context.Service<SessionImportService>()('@rondo/ingest-telegram/SessionImportService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const aliasService = yield* AliasService;
        const rosterService = yield* RosterService;
        const liveChatService = yield* LiveChatService;
        const sessionRepository = yield* SessionRepository;

        const upsertSessionRows = Effect.fn('SessionImportService.upsertSessionRows')(function* (
            context: SessionContextInterface,
            reference: ReferenceIdsInterface,
            { existing, liveSessionIds }: { readonly existing: Existing; readonly liveSessionIds: ReadonlySet<SessionIdType> }
        ) {
            const { communityId, config, plan } = context;
            const matched = matchPlannedSessions(context, reference, existing);
            const planned = [];
            for (const [index, item] of plan.sessions.entries()) {
                const startsAt = startOf(item, config.timeZone);
                const activityId = yield* requireStored(reference.activityIdBySport.get(item.sport));
                const found = matched[index];

                planned.push({
                    keep:
                        isDefined(found) &&
                        (found.source !== RecordSourceEnum.IMPORT || liveSessionIds.has(found.id) || existing.edited.has(found.id)),
                    row: {
                        id: found?.id,
                        communityId,
                        activityId,
                        venueId: lookupId(reference.venueIdByKey, item.venueKey) ?? null,
                        localDate: item.localDate,
                        startsAt,
                        endsAt: addMillis(startsAt, gameDurationMinutes * 60_000),
                        status: item.status,
                        capacityMax: item.capacityMax,
                        fieldsPlanned: item.fieldsPlanned,
                        format: item.format,
                        cancelReason: item.cancelReason,
                        reviewReason: item.reviewReason ?? null,
                        title: item.title,
                        source: RecordSourceEnum.IMPORT,
                        confidence: item.confidence
                    }
                });
            }
            const idByKey = new Map<string, SessionIdType>();

            for (const batch of chunks(planned.filter(({ keep }) => !keep))) {
                const rows = yield* db
                    .insert(session)
                    .values(batch.map(({ row }) => row))
                    .onConflictDoUpdate({
                        target: session.id,
                        set: {
                            localDate: sql`excluded.local_date`,
                            activityId: sql`excluded.activity_id`,
                            venueId: sql`coalesce(excluded.venue_id, ${session.venueId})`,
                            startsAt: sql`excluded.starts_at`,
                            endsAt: sql`excluded.ends_at`,
                            status: sql`excluded.status`,
                            capacityMax: sql`excluded.capacity_max`,
                            fieldsPlanned: sql`excluded.fields_planned`,
                            format: sql`excluded.format`,
                            cancelReason: sql`excluded.cancel_reason`,
                            reviewReason: sql`excluded.review_reason`,
                            title: sql`excluded.title`,
                            confidence: sql`excluded.confidence`
                        }
                    })
                    .returning({ id: session.id, startsAt: session.startsAt, activityId: session.activityId });

                for (const row of rows) {
                    idByKey.set(gameKey(row), row.id);
                }
            }

            const sessionIds = yield* Effect.all(
                Array.from(planned, ({ row }) => requireStored(row.id ?? idByKey.get(gameKey(row)))),
                { concurrency: 1 }
            );

            return { sessionIds, ambiguousDates: existing.ambiguousDates };
        });

        const replaceEntries = Effect.fn('SessionImportService.replaceEntries')(function* (
            context: SessionContextInterface,
            directory: DirectoryInterface,
            games: readonly SessionLineupInterface[]
        ) {
            const { otherChats } = context.config;
            const previous: EntryRowType[] = [];

            for (const batch of chunks(games)) {
                const deleted = yield* db
                    .delete(lineupEntry)
                    .where(
                        inArray(
                            lineupEntry.sessionId,
                            batch.map(({ sessionId }) => sessionId)
                        )
                    )
                    .returning();
                previous.push(...deleted);
            }

            const chats = { mainChatId: context.mainChatId, otherChats };
            const manual = previous
                .filter(entry => entry.resolvedBy === EntryResolutionEnum.MANUAL)
                .map(entry =>
                    Object.assign(entry, {
                        messageId: Option.getOrElse(
                            postIdIn(chats, { chatId: entry.chatId ?? null, messageId: entry.messageId }),
                            () => entry.messageId
                        )
                    })
                );
            const requests = guestRequestEntries(context, directory, games);
            const entries = games.flatMap(({ sessionId, lineup }) =>
                isDefined(lineup)
                    ? entriesOf({ sessionId, lineup, directory, manual: manual.filter(entry => entry.sessionId === sessionId) })
                    : []
            );

            const rows = [...entries, ...requests.entries].map(entry => Object.assign(entry, sourceOf(otherChats, entry.messageId)));

            yield* insertMany(rows, batch => db.insert(lineupEntry).values(batch));
            yield* aliasService.markShared(context.communityId);
            yield* rosterService.sync([
                ...new Set([...previous, ...entries].filter(entry => entry.teamOrdinal > 0).map(entry => entry.sessionId))
            ]);

            return { entries: entries.length, unassigned: requests.unassigned };
        });

        const loadSessions = Effect.fn('SessionImportService.loadSessions')(function* (
            input: LoadContextInterface,
            reference: ReferenceIdsInterface,
            directory: DirectoryInterface
        ) {
            const mainChatId = yield* liveChatService.mainChatId(input.config);
            const context = { ...input, mainChatId };
            const live = yield* liveChatService.liveMessages(context.config, mainChatId);
            const liveSessionIds = new Set(live.map(({ sessionId }) => sessionId));
            const lineups = live.filter(({ isLineup }) => isLineup);
            const liveLineups = new Set(lineups.map(({ sessionId }) => sessionId));
            const published = yield* sessionRepository.publishedLineups(context.communityId);
            const isMainPost = (messageId: number): boolean => !isDefined(sourceOf(context.config.otherChats, messageId).chatId);
            const stored = lineups.filter(({ isStored }) => isStored);
            const storedLineups = new Set(
                [...stored.filter(({ isOtherChat }) => !isOtherChat), ...published].map(({ sessionId }) => sessionId)
            );
            const otherLineups = new Set(stored.map(({ sessionId }) => sessionId));
            const existing = yield* sessionRepository.existingSessions(context, live);
            const { sessionIds, ambiguousDates } = yield* upsertSessionRows(context, reference, { existing, liveSessionIds });

            const planned = Arr.zipWith(context.plan.sessions, sessionIds, ({ lineup, pollMessageIds }, sessionId) => ({
                sessionId,
                lineup,
                pollMessageIds
            }))
                .filter(({ sessionId, lineup }) => !storedLineups.has(sessionId) && (isDefined(lineup) || !liveLineups.has(sessionId)))
                .filter(({ sessionId, lineup }) => !otherLineups.has(sessionId) || (isDefined(lineup) && isMainPost(lineup.messageId)));
            const manual = yield* sessionRepository.manualLineups(context.communityId);
            const manualSessionIds = new Set(manual.map(({ sessionId }) => sessionId));
            const games = planned.filter(({ sessionId, lineup }) => isDefined(lineup) || !manualSessionIds.has(sessionId));
            const withoutSquad = games.filter(({ lineup }) => !isDefined(lineup)).map(({ sessionId }) => sessionId);

            yield* sessionRepository.deleteStaleSessions(context, new Set([...sessionIds, ...liveSessionIds]), new Set(withoutSquad));

            const teams = yield* sessionRepository.upsertTeams(reference, games);
            const { entries, unassigned } = yield* replaceEntries(context, directory, games);

            return { sessionIds, ambiguousDates, teams, entries, unassignedGuestRequests: unassigned };
        });

        return { loadSessions };
    })
}) {
    static readonly layer = Layer.effect(SessionImportService, SessionImportService.make);
}

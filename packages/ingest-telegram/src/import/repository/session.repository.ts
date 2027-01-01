import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, RecordSourceEnum } from '@rondo/contracts';
import { insertMany } from '@rondo/core';
import {
    DbService,
    session,
    lineupEntry,
    sourceRef,
    extraction,
    sessionChange,
    teamMember,
    signup,
    attendance,
    team,
    AssignedByEnum,
    EntryResolutionEnum
} from '@rondo/db';
import { and, eq, sql, notExists, gt, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { postIdIn } from '../../plan/util/post-id-in.util.ts';
import { maxRemovedShare } from '../constant/max-removed-share.constant.ts';
import { sessionEntity } from '../constant/session-entity.constant.ts';
import { TooManyRemovedGamesError } from '../error/too-many-removed-games.error.ts';

import type { LoadContextInterface } from '../interface/load-context.interface.ts';
import type { ReferenceIdsInterface } from '../interface/reference-ids.interface.ts';
import type { SessionContextInterface } from '../interface/session-context.interface.ts';
import type { SessionLineupInterface } from '../interface/session-lineup.interface.ts';
import type { LiveMessagesType } from '../type/live-messages.type.ts';

const isManualIn = (sessionId: typeof session.id) =>
    and(eq(lineupEntry.sessionId, sessionId), eq(lineupEntry.resolvedBy, EntryResolutionEnum.MANUAL));

export class SessionRepository extends Context.Service<SessionRepository>()('@rondo/ingest-telegram/SessionRepository', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const publishedLineups = Effect.fn('SessionRepository.publishedLineups')(function* (communityId: CommunityIdType) {
            return yield* db
                .selectDistinct({ sessionId: teamMember.sessionId })
                .from(teamMember)
                .innerJoin(session, eq(session.id, teamMember.sessionId))
                .where(and(eq(session.communityId, communityId), eq(teamMember.assignedBy, AssignedByEnum.BALANCER)));
        });

        const manualLineups = Effect.fn('SessionRepository.manualLineups')(function* (communityId: CommunityIdType) {
            return yield* db
                .selectDistinct({ sessionId: lineupEntry.sessionId })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(and(eq(session.communityId, communityId), eq(lineupEntry.resolvedBy, EntryResolutionEnum.MANUAL)));
        });

        const existingSessions = Effect.fn('SessionRepository.existingSessions')(function* (
            { communityId, config, mainChatId }: SessionContextInterface,
            live: LiveMessagesType
        ) {
            const rows = yield* db
                .select({
                    id: session.id,
                    localDate: session.localDate,
                    startsAt: session.startsAt,
                    activityId: session.activityId,
                    source: session.source
                })
                .from(session)
                .where(eq(session.communityId, communityId));
            const references = yield* db
                .select({ chatId: sourceRef.chatId, messageId: sourceRef.messageId, sessionId: extraction.entityId })
                .from(sourceRef)
                .innerJoin(extraction, eq(extraction.sourceRefId, sourceRef.id))
                .where(and(eq(sourceRef.communityId, communityId), eq(extraction.entityType, sessionEntity)));
            const changed = yield* db
                .select({ id: sessionChange.sessionId, isDecision: sql<boolean>`${sessionChange.diff} ? 'decision'` })
                .from(sessionChange)
                .innerJoin(session, eq(session.id, sessionChange.sessionId))
                .where(eq(session.communityId, communityId));
            const chats = { mainChatId, otherChats: config.otherChats };
            const otherIds = new Set(config.otherChats?.map(({ chatId }) => chatId));
            const rowById = new Map(rows.map(row => [row.id, row]));
            const byDay = new Map<string, typeof rows>();

            for (const row of rows) {
                const key = `${row.localDate}|${row.activityId}`;
                byDay.set(key, [...(byDay.get(key) ?? []), row]);
            }

            const posted = [
                ...references.map(({ chatId, sessionId }) => ({ sessionId, isOtherChat: otherIds.has(chatId ?? 0) })),
                ...live.map(({ sessionId, isOtherChat }) => ({ sessionId, isOtherChat }))
            ];
            const ofMain = new Set(posted.filter(({ isOtherChat }) => !isOtherChat).map(({ sessionId }) => sessionId));
            const ofOther = new Set(posted.map(({ sessionId }) => sessionId).filter(id => !ofMain.has(id)));
            const decided = new Set(changed.filter(({ isDecision }) => isDecision).map(({ id }) => id));

            return {
                edited: new Set(changed.map(({ id }) => id)),
                decided,
                ofOther,
                ambiguousDates: [...byDay.values()].flatMap(games => {
                    const [first, second] = games.filter(({ id }) => decided.has(id));

                    return isDefined(first) && isDefined(second) ? [first.localDate] : [];
                }),
                byMessage: new Map([
                    ...references.flatMap(row =>
                        Option.toArray(postIdIn(chats, row)).map(postId => [postId, rowById.get(row.sessionId)] as const)
                    ),
                    ...live.flatMap(({ postId, sessionId }) => Option.toArray(postId).map(id => [id, rowById.get(sessionId)] as const))
                ]),
                byDay
            };
        });

        const deleteStaleSessions = Effect.fn('SessionRepository.deleteStaleSessions')(function* (
            { communityId, allowRemoval }: LoadContextInterface,
            currentIds: ReadonlySet<SessionIdType>,
            withoutSquad: ReadonlySet<SessionIdType>
        ) {
            const imported = yield* db.$count(
                session,
                and(eq(session.communityId, communityId), eq(session.source, RecordSourceEnum.IMPORT))
            );
            const stored = yield* db
                .select({ id: session.id, date: session.localDate })
                .from(session)
                .where(
                    and(
                        eq(session.communityId, communityId),
                        eq(session.source, RecordSourceEnum.IMPORT),
                        notExists(db.select().from(lineupEntry).where(isManualIn(session.id))),
                        notExists(
                            db
                                .select()
                                .from(teamMember)
                                .where(and(eq(teamMember.sessionId, session.id), eq(teamMember.assignedBy, AssignedByEnum.BALANCER)))
                        ),
                        notExists(db.select().from(sessionChange).where(eq(sessionChange.sessionId, session.id))),
                        notExists(db.select().from(signup).where(eq(signup.sessionId, session.id))),
                        notExists(
                            db
                                .select()
                                .from(attendance)
                                .where(and(eq(attendance.sessionId, session.id), eq(attendance.source, RecordSourceEnum.MANUAL)))
                        )
                    )
                );
            const stale = stored.filter(({ id }) => !currentIds.has(id));
            const staleIds = stale.map(({ id }) => id);
            const squads = yield* db
                .selectDistinct({ id: session.id, date: session.localDate })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(and(eq(session.communityId, communityId), gt(lineupEntry.teamOrdinal, 0)));
            const lost = squads.filter(({ id }) => withoutSquad.has(id) || staleIds.includes(id));
            const isTooMany = stale.length > imported * maxRemovedShare || lost.length > squads.length * maxRemovedShare;

            if (allowRemoval !== true && isTooMany) {
                const dates = [...new Set([...stale, ...lost].map(({ date }) => date))].toSorted();

                return yield* TooManyRemovedGamesError.make({ dates, imported });
            }

            return yield* isNotEmptyArray(staleIds)
                ? db.delete(session).where(inArray(session.id, staleIds)).pipe(Effect.asVoid)
                : Effect.void;
        });

        const upsertTeams = Effect.fn('SessionRepository.upsertTeams')(function* (
            reference: ReferenceIdsInterface,
            games: readonly SessionLineupInterface[]
        ) {
            const rows = games.flatMap(({ sessionId, lineup }) =>
                (lineup?.teams ?? []).map(({ ordinal, emoji }) => ({
                    sessionId,
                    ordinal,
                    colorId: reference.colorIdByEmoji.get(emoji) ?? null
                }))
            );

            yield* insertMany(games, batch =>
                db.execute(
                    sql`delete from ${team} where ${team.ordinal} > case ${team.sessionId} ${sql.join(
                        batch.map(({ sessionId, lineup }) => sql`when ${sessionId}::uuid then ${lineup?.teams.length ?? 0}::int`),
                        sql` `
                    )} else 32767 end`
                )
            );
            yield* insertMany(rows, batch =>
                db
                    .insert(team)
                    .values(batch)
                    .onConflictDoUpdate({ target: [team.sessionId, team.ordinal], set: { colorId: sql`excluded.color_id` } })
            );

            return rows.length;
        });

        return { existingSessions, manualLineups, publishedLineups, deleteStaleSessions, upsertTeams };
    })
}) {
    static readonly layer = Layer.effect(SessionRepository, SessionRepository.make);
}

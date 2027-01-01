import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    requireStored,
    DbService,
    lineupDelivery,
    team,
    teamColor,
    teamDraft,
    teamMember,
    AssignedByEnum,
    LineupDeliveryStatusEnum
} from '@rondo/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { badgeOfColour } from '../../@generic/util/badge-of-colour.util.ts';
import { badgeOfRow } from '../../@generic/util/badge-of-row.util.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { ownPublish } from '../../lineup/util/own-publish.util.ts';

import type { ClaimInterface } from '../interface/claim.interface.ts';
import type { PlannedDeliveryInterface } from '../interface/planned-delivery.interface.ts';
import type { PostTeamInterface } from '../interface/post-team.interface.ts';
import type { SessionIdType, CommunityIdType } from '@rondo/contracts';

export class LineupRepository extends Context.Service<LineupRepository>()('@rondo/core/LineupRepository', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const colourIdOf = Effect.fn('LineupRepository.colourIdOf')(function* (communityId: CommunityIdType, colour: string) {
            const rows = yield* db.select().from(teamColor).where(eq(teamColor.communityId, communityId));
            const badge = badgeOfColour(colour);
            if (!isDefined(badge)) {
                return null;
            }
            const found = rows.find(row => badgeOfRow(row)?.colour === badge.colour);

            if (isDefined(found)) {
                return found.id;
            }

            const [created] = yield* db
                .insert(teamColor)
                .values({ communityId, name: colour, emoji: badge.badge })
                .onConflictDoUpdate({ target: [teamColor.communityId, teamColor.name], set: { name: colour } })
                .returning({ id: teamColor.id });

            return yield* requireStored(created?.id);
        });

        const storeSquad = Effect.fn('LineupRepository.storeSquad')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            teams: readonly PostTeamInterface[]
        ) {
            const publishedAt = yield* DateTime.nowAsDate;
            const existing = yield* db.select({ id: team.id, ordinal: team.ordinal }).from(team).where(eq(team.sessionId, sessionId));
            yield* db.delete(team).where(and(eq(team.sessionId, sessionId), gt(team.ordinal, teams.length)));
            yield* db.delete(teamMember).where(eq(teamMember.sessionId, sessionId));

            for (const [index, posted] of teams.entries()) {
                const ordinal = index + 1;
                const colorId = yield* colourIdOf(communityId, posted.colour ?? '');
                const kept = existing.find(entry => entry.ordinal === ordinal);
                const [stored] = isDefined(kept)
                    ? yield* db.update(team).set({ colorId, publishedAt }).where(eq(team.id, kept.id)).returning({ id: team.id })
                    : yield* db.insert(team).values({ sessionId, ordinal, colorId, publishedAt }).returning({ id: team.id });

                const teamId = yield* requireStored(stored?.id);
                if (isNotEmptyArray(posted.members)) {
                    yield* db.insert(teamMember).values(
                        posted.members.map(member => ({
                            teamId,
                            sessionId,
                            personId: member.personId,
                            isGk: member.isGk,
                            assignedBy: AssignedByEnum.BALANCER
                        }))
                    );
                }
            }
        });

        const claimDelivery = Effect.fn('LineupRepository.claimDelivery')(function* (
            sessionId: SessionIdType,
            delivery: PlannedDeliveryInterface,
            now: Date
        ) {
            if (!isDefined(delivery.stored)) {
                const [inserted] = yield* db
                    .insert(lineupDelivery)
                    .values({
                        sessionId,
                        chatId: delivery.chatId,
                        topicId: delivery.topicId,
                        status: LineupDeliveryStatusEnum.CLAIMED,
                        updatedAt: now
                    })
                    .onConflictDoNothing()
                    .returning({ token: lineupDelivery.token });

                return inserted?.token ?? null;
            }

            const [claimed] = yield* db
                .update(lineupDelivery)
                .set({ status: LineupDeliveryStatusEnum.CLAIMED, token: sql`gen_random_uuid()`, updatedAt: now })
                .where(
                    and(
                        eq(lineupDelivery.sessionId, sessionId),
                        eq(lineupDelivery.chatId, delivery.chatId),
                        eq(lineupDelivery.token, delivery.token ?? '')
                    )
                )
                .returning({ token: lineupDelivery.token });

            return claimed?.token ?? null;
        });

        const releasePublish = Effect.fn('LineupRepository.releasePublish')(function* (sessionId: SessionIdType, token: string) {
            yield* db
                .update(teamDraft)
                .set({ publishToken: null, publishAt: null })
                .where(ownPublish(sessionId, token))
                .pipe(Effect.catchCause(cause => Effect.logError('lineup_release_failed', causeCodes(cause), { sessionId })));
        });

        const interrupt = Effect.fn('LineupRepository.interrupt')(function* (sessionId: SessionIdType, claims: readonly ClaimInterface[]) {
            for (const [index, { token, delivery }] of claims.entries()) {
                const previous =
                    delivery.stored === LineupDeliveryStatusEnum.SENT ? LineupDeliveryStatusEnum.SENT : LineupDeliveryStatusEnum.REFUSED;
                const unknown =
                    index === 0 ||
                    delivery.stored === LineupDeliveryStatusEnum.CLAIMED ||
                    delivery.stored === LineupDeliveryStatusEnum.UNCERTAIN;
                yield* db
                    .update(lineupDelivery)
                    .set({ status: unknown ? LineupDeliveryStatusEnum.UNCERTAIN : previous })
                    .where(
                        and(
                            eq(lineupDelivery.sessionId, sessionId),
                            eq(lineupDelivery.token, token),
                            eq(lineupDelivery.status, LineupDeliveryStatusEnum.CLAIMED)
                        )
                    );
            }
        });

        const ownsPublish = Effect.fn('LineupRepository.ownsPublish')(function* (sessionId: SessionIdType, token: string) {
            const [own] = yield* db.select({ sessionId: teamDraft.sessionId }).from(teamDraft).where(ownPublish(sessionId, token));
            return isDefined(own);
        });
        const markPublished = Effect.fn('LineupRepository.markPublished')(function* (sessionId: SessionIdType, now: Date) {
            yield* db.update(teamDraft).set({ publishedAt: now }).where(eq(teamDraft.sessionId, sessionId));
        });
        return { ownsPublish, markPublished, interrupt, storeSquad, claimDelivery, releasePublish };
    })
}) {
    static readonly layer = Layer.effect(LineupRepository, LineupRepository.make);
}

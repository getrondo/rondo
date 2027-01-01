import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, type PersonIdType, SessionStatusEnum } from '@rondo/contracts';
import { DbService, auditLog, person, roleGrant, session, team, teamDraft, telegramAccount, ActorKindEnum, RoleEnum } from '@rondo/db';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { AccessService } from '../../community/service/access.service.ts';
import { personLocale } from '../../person/util/person-locale.util.ts';
import { afterStartMs } from '../constant/after-start-ms.constant.ts';

const minute = 60_000;

const longestLeadMs = 6 * 60 * minute;

const debounceMs = 5 * minute;

const takeOverMs = 15 * minute;

const lastCallMs = 15 * minute;

// A job that was cut off leaves its claim behind: without a reached admin it is taken over
const isProposable = (sessionId: SessionIdType, now: Date) =>
    and(
        eq(teamDraft.sessionId, sessionId),
        or(
            isNull(teamDraft.proposedAt),
            and(
                lte(teamDraft.proposedAt, addMillis(now, -takeOverMs)),
                sql`not exists (select 1 from audit.log where action = 'teams.proposed' and entity_id = ${sessionId} and at >= ${teamDraft.proposedAt})`
            )
        )
    );

const offerPauseMs = 30 * 24 * 60 * minute;

export class TeamScheduleService extends Context.Service<TeamScheduleService>()('@rondo/core/TeamScheduleService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const accessService = yield* AccessService;

        const gamesNearStart = Effect.fn('TeamScheduleService.gamesNearStart')(function* (now: Date) {
            return yield* db
                .select({ id: session.id, communityId: session.communityId, startsAt: session.startsAt })
                .from(session)
                .where(
                    and(
                        inArray(session.status, [SessionStatusEnum.OPEN, SessionStatusEnum.FULL, SessionStatusEnum.LOCKED]),
                        gt(session.startsAt, addMillis(now, -afterStartMs)),
                        lte(session.startsAt, addMillis(now, longestLeadMs))
                    )
                )
                .orderBy(session.startsAt)
                .limit(50);
        });

        const hasStoredTeams = Effect.fn('TeamScheduleService.hasStoredTeams')(function* (sessionId: SessionIdType) {
            const [row] = yield* db.select({ id: team.id }).from(team).where(eq(team.sessionId, sessionId)).limit(1);

            return isDefined(row);
        });

        const canPropose = Effect.fn('TeamScheduleService.canPropose')(function* (sessionId: SessionIdType, now: Date) {
            const found = yield* db.select({ id: teamDraft.sessionId }).from(teamDraft).where(isProposable(sessionId, now));

            return isNotEmptyArray(found);
        });

        const recordProposalReached = Effect.fn('TeamScheduleService.recordProposalReached')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            at: Date
        ) {
            yield* db.insert(auditLog).values({
                actorKind: ActorKindEnum.BOT,
                communityId,
                action: 'teams.proposed',
                entityType: 'session',
                entityId: sessionId,
                at
            });
        });

        const claimProposal = Effect.fn('TeamScheduleService.claimProposal')(function* (sessionId: SessionIdType, now: Date) {
            const claimed = yield* db
                .update(teamDraft)
                .set({ proposedAt: now })
                .where(isProposable(sessionId, now))
                .returning({ sessionId: teamDraft.sessionId });

            return isNotEmptyArray(claimed);
        });

        const releaseProposal = Effect.fn('TeamScheduleService.releaseProposal')(function* (sessionId: SessionIdType) {
            yield* db.update(teamDraft).set({ proposedAt: null }).where(eq(teamDraft.sessionId, sessionId));
        });

        const claimFewNotice = Effect.fn('TeamScheduleService.claimFewNotice')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType
        ) {
            const inserted = yield* db.withCommunityLock(
                { id: communityId },
                db.execute(sql`
        insert into audit.log (id, actor_kind, community_id, action, entity_type, entity_id)
        select gen_random_uuid(), 'bot', ${communityId}::uuid, 'teams.few', 'session', ${sessionId}
        where not exists (select 1 from audit.log where action = 'teams.few' and entity_id = ${sessionId})
        returning id
    `)
            );

            return isNotEmptyArray(inserted.rows);
        });

        const claimNotice = Effect.fn('TeamScheduleService.claimNotice')(function* (sessionId: SessionIdType, now: Date, startsAt: Date) {
            const isLastCall = now.getTime() >= startsAt.getTime() - lastCallMs;
            const claimed = yield* db
                .update(teamDraft)
                .set({ notifiedAt: now })
                .where(
                    and(
                        eq(teamDraft.sessionId, sessionId),
                        or(isNotNull(teamDraft.proposedAt), isNotNull(teamDraft.publishedAt)),
                        sql`${teamDraft.changedAt} > coalesce(${teamDraft.notifiedAt}, ${teamDraft.proposedAt}, 'epoch'::timestamptz)`,
                        isLastCall
                            ? sql`true`
                            : sql`coalesce(greatest(${teamDraft.proposedAt}, ${teamDraft.notifiedAt}), 'epoch'::timestamptz) <= ${addMillis(now, -debounceMs)}`
                    )
                )
                .returning({ sessionId: teamDraft.sessionId });

            return isNotEmptyArray(claimed);
        });

        const releaseNotice = Effect.fn('TeamScheduleService.releaseNotice')(function* (
            sessionId: SessionIdType,
            claimedAt: Date,
            previous: Date | null
        ) {
            yield* db
                .update(teamDraft)
                .set({ notifiedAt: previous })
                .where(and(eq(teamDraft.sessionId, sessionId), eq(teamDraft.notifiedAt, claimedAt)));
        });

        const pendingNotices = Effect.fn('TeamScheduleService.pendingNotices')(function* (sessionIds: readonly SessionIdType[]) {
            if (!isNotEmptyArray(sessionIds)) {
                return [];
            }

            return yield* db
                .select({ sessionId: teamDraft.sessionId })
                .from(teamDraft)
                .where(
                    and(
                        inArray(teamDraft.sessionId, [...sessionIds]),
                        sql`${teamDraft.changedAt} > coalesce(${teamDraft.notifiedAt}, ${teamDraft.proposedAt}, 'epoch'::timestamptz)`
                    )
                );
        });

        const communityAdmins = Effect.fn('TeamScheduleService.communityAdmins')(function* (communityId: CommunityIdType) {
            const granted = yield* db
                .selectDistinctOn([telegramAccount.personId], {
                    tgUserId: telegramAccount.tgUserId,
                    preferredLocale: person.preferredLocale,
                    languageCode: telegramAccount.languageCode
                })
                .from(roleGrant)
                .innerJoin(telegramAccount, eq(telegramAccount.personId, roleGrant.personId))
                .innerJoin(person, eq(person.id, telegramAccount.personId))
                .where(
                    and(
                        eq(roleGrant.communityId, communityId),
                        inArray(roleGrant.role, [RoleEnum.OWNER, RoleEnum.ORGANIZER]),
                        sql`${roleGrant.valid} @> now()`
                    )
                )
                .orderBy(telegramAccount.personId, desc(telegramAccount.lastSeenAt));

            const ownerIds = [...accessService.ownerTgUserIds].filter(tgUserId => !granted.some(row => row.tgUserId === tgUserId));
            const admins = granted.map(row => ({ tgUserId: row.tgUserId, locale: personLocale(row.preferredLocale, row.languageCode) }));

            return [...admins, ...(yield* accessService.recipientsOf(ownerIds))];
        });

        const claimLevelsOffer = Effect.fn('TeamScheduleService.claimLevelsOffer')(function* (
            communityId: CommunityIdType,
            personId: PersonIdType | null,
            now: Date
        ) {
            if (!isDefined(personId)) {
                return false;
            }

            const claimed = yield* db.execute(sql`
        insert into audit.log (id, actor_person_id, actor_kind, community_id, action, entity_type, entity_id, at)
        select gen_random_uuid(), ${personId}::uuid, 'user', ${communityId}::uuid, 'teams.levels_offer', 'person', ${personId}, ${now}
        where not exists (
            select 1 from play_private.rating level join org.activity sport on sport.id = level.activity_id where sport.community_id = ${communityId}::uuid
        )
        and (
            select count(distinct game.id) from scheduling.session game join play.team squad on squad.session_id = game.id
            where game.community_id = ${communityId}::uuid and game.starts_at < ${now}
        ) >= 3
        and not exists (
            select 1 from audit.log offered where offered.action = 'teams.levels_offer' and offered.entity_id = ${personId}
                and offered.community_id = ${communityId}::uuid and offered.at > ${addMillis(now, -offerPauseMs)}
        )
        returning id
    `);

            return isNotEmptyArray(claimed.rows);
        });

        return {
            gamesNearStart,
            hasStoredTeams,
            canPropose,
            recordProposalReached,
            claimProposal,
            releaseProposal,
            claimFewNotice,
            claimNotice,
            releaseNotice,
            pendingNotices,
            communityAdmins,
            claimLevelsOffer
        };
    })
}) {
    static readonly layer = Layer.effect(TeamScheduleService, TeamScheduleService.make);
}

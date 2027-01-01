import { isDefined } from '@rnw-community/shared';
import {
    AliasKindEnum,
    AliasLinkStatusEnum,
    AliasResolutionEnum,
    SessionStatusEnum,
    VoteChoiceEnum,
    type AliasIdType,
    type SessionIdType,
    type CommunityIdType,
    type PersonIdType
} from '@rondo/contracts';
import {
    DbService,
    aliasLink,
    lineupEntry,
    personAlias,
    session,
    telegramAccount,
    community,
    importedPoll,
    pollVote,
    telegramPoll,
    EntryResolutionEnum
} from '@rondo/db';
import { and, asc, eq, sql, isNull, ne, desc, inArray, notExists } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { entryIndex } from '../util/entry-index.util.ts';
import { suggestLinks } from '../util/suggest-links.util.ts';

import type { AliasGameInterface } from '../interface/alias-game.interface.ts';
import type { EvidenceEntryInterface } from '../interface/evidence-entry.interface.ts';
import type { LinkDecisionsInterface } from '../interface/link-decisions.interface.ts';
import type { LinkEvidenceInterface } from '../interface/link-evidence.interface.ts';
import type { SquadInterface } from '../interface/squad.interface.ts';

const timelinesOf = (
    entries: readonly EvidenceEntryInterface[],
    squadById: ReadonlyMap<SessionIdType, SquadInterface>
): Map<AliasIdType, AliasGameInterface[]> => {
    const players = new Map<AliasIdType, Map<SessionIdType, number>>();

    for (const { aliasId, sessionId, resolvedBy } of entries) {
        if (isDefined(aliasId) && resolvedBy !== EntryResolutionEnum.MANUAL) {
            const games = players.get(aliasId) ?? new Map<SessionIdType, number>();
            games.set(sessionId, (games.get(sessionId) ?? 0) + 1);
            players.set(aliasId, games);
        }
    }

    return new Map(
        [...players].map(([aliasId, games]) => [
            aliasId,
            [...games].flatMap(([sessionId, count]) => {
                const squad = squadById.get(sessionId);

                return isDefined(squad) ? [{ ...squad, players: count }] : [];
            })
        ])
    );
};

export class LinkEvidenceService extends Context.Service<LinkEvidenceService>()('@rondo/core/LinkEvidenceService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const load = Effect.fn('LinkEvidenceService.load')(function* (communityId: CommunityIdType, isMainOnly = false) {
            const otherChatPoll = db
                .select({ pollId: telegramPoll.pollId })
                .from(telegramPoll)
                .innerJoin(community, eq(community.id, communityId))
                .where(
                    and(
                        eq(telegramPoll.pollId, pollVote.pollId),
                        sql`${community.settings} #> '{ingest,otherChats}' @> jsonb_build_array(jsonb_build_object('chatId', ${telegramPoll.chatId}))`
                    )
                );
            const votes = yield* db
                .selectDistinctOn([pollVote.sessionId, telegramAccount.personId], {
                    sessionId: pollVote.sessionId,
                    personId: telegramAccount.personId,
                    choice: pollVote.choice
                })
                .from(pollVote)
                .innerJoin(session, eq(session.id, pollVote.sessionId))
                .innerJoin(telegramAccount, eq(telegramAccount.tgUserId, pollVote.tgUserId))
                .leftJoin(importedPoll, eq(importedPoll.pollId, pollVote.pollId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        inArray(pollVote.choice, [VoteChoiceEnum.YES, VoteChoiceEnum.NO]),
                        ...(isMainOnly ? [isNull(importedPoll.chatId), notExists(otherChatPoll)] : [])
                    )
                )
                .orderBy(pollVote.sessionId, telegramAccount.personId, desc(pollVote.votedAt));
            const entries: EvidenceEntryInterface[] = yield* db
                .select({
                    id: lineupEntry.id,
                    sessionId: lineupEntry.sessionId,
                    aliasId: lineupEntry.aliasId,
                    personId: lineupEntry.personId,
                    resolvedBy: lineupEntry.resolvedBy,
                    kind: personAlias.kind,
                    isMain: sql<boolean>`${lineupEntry.chatId} is null`,
                    date: session.localDate
                })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .leftJoin(personAlias, eq(personAlias.id, lineupEntry.aliasId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        eq(lineupEntry.isGuest, false),
                        ne(session.status, SessionStatusEnum.CANCELLED),
                        ...(isMainOnly ? [isNull(lineupEntry.chatId)] : [])
                    )
                )
                .orderBy(asc(session.localDate), asc(lineupEntry.sessionId), asc(lineupEntry.teamOrdinal), asc(lineupEntry.position));
            const yesBySession = new Map<SessionIdType, Set<PersonIdType>>();

            for (const { choice, sessionId, personId } of votes) {
                if (!isDefined(sessionId)) {
                    continue;
                }
                const yes = yesBySession.get(sessionId) ?? new Set();
                yesBySession.set(sessionId, choice === VoteChoiceEnum.YES && isDefined(personId) ? yes.add(personId) : yes);
            }

            const squadById = new Map<SessionIdType, SquadInterface>(
                entries.map(({ sessionId, date }) => [sessionId, { sessionId, date, yes: yesBySession.get(sessionId) ?? null }])
            );

            return {
                squads: [...squadById.values()],
                timelines: timelinesOf(
                    entries.filter(({ kind }) => kind === AliasKindEnum.NICKNAME),
                    squadById
                ),
                sharedTimelines: timelinesOf(
                    entries.filter(({ kind }) => kind === AliasKindEnum.PLACEHOLDER),
                    squadById
                ),
                ...entryIndex(entries)
            } satisfies LinkEvidenceInterface;
        });

        const openAliases = Effect.fn('LinkEvidenceService.openAliases')(function* (communityId: CommunityIdType) {
            const open = yield* db
                .select()
                .from(personAlias)
                .where(
                    and(
                        eq(personAlias.communityId, communityId),
                        inArray(personAlias.resolution, [AliasResolutionEnum.UNRESOLVED, AliasResolutionEnum.SUGGESTED])
                    )
                );

            return new Map(open.map(alias => [alias.id, alias]));
        });

        const decisions = Effect.fn('LinkEvidenceService.decisions')(function* (communityId: CommunityIdType) {
            const rejections = yield* db
                .selectDistinct({ aliasId: aliasLink.aliasId, personId: aliasLink.personId, sessionId: lineupEntry.sessionId })
                .from(aliasLink)
                .innerJoin(lineupEntry, eq(lineupEntry.aliasId, aliasLink.aliasId))
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(
                    and(
                        eq(aliasLink.communityId, communityId),
                        eq(aliasLink.status, AliasLinkStatusEnum.REJECTED),
                        sql`${aliasLink.during} @> ${session.localDate}`
                    )
                );
            const approvals = yield* db
                .selectDistinct({ aliasId: aliasLink.aliasId, personId: aliasLink.personId })
                .from(aliasLink)
                .innerJoin(personAlias, eq(personAlias.id, aliasLink.aliasId))
                .where(
                    and(
                        eq(aliasLink.communityId, communityId),
                        eq(aliasLink.status, AliasLinkStatusEnum.APPROVED),
                        eq(personAlias.kind, AliasKindEnum.NICKNAME)
                    )
                );
            const rejected = new Set(rejections.map(row => `${row.aliasId}|${row.personId}|${row.sessionId}`));
            const nicknames = new Map<PersonIdType, Set<AliasIdType>>();

            for (const { aliasId, personId } of approvals) {
                nicknames.set(personId, (nicknames.get(personId) ?? new Set()).add(aliasId));
            }

            return {
                isRejected: (aliasId, personId, sessionIds) =>
                    sessionIds.some(sessionId => rejected.has(`${aliasId}|${personId}|${sessionId}`)),
                hasOtherNickname: (aliasId, personId) => nicknames.has(personId) && nicknames.get(personId)?.has(aliasId) !== true
            } satisfies LinkDecisionsInterface;
        });

        const suggest = Effect.fn('LinkEvidenceService.suggest')(function* (communityId: CommunityIdType, limit: number) {
            const evidence = yield* load(communityId);
            const open = yield* openAliases(communityId);
            const periods = new Map<PersonIdType, { first: string; last: string }>();

            for (const { personId, resolvedBy, date } of evidence.entries) {
                if (isDefined(personId) && resolvedBy !== EntryResolutionEnum.GUEST) {
                    periods.set(personId, { first: periods.get(personId)?.first ?? date, last: date });
                }
            }

            const unlinked = new Map([...evidence.timelines].filter(([aliasId]) => open.has(aliasId)));

            const ranked = suggestLinks({ ...evidence, timelines: unlinked }, periods).flatMap(suggestion => {
                const alias = open.get(suggestion.aliasId);

                return isDefined(alias) ? [Object.assign(suggestion, { alias: alias.alias })] : [];
            });
            return ranked.slice(0, limit);
        });

        return { load, openAliases, decisions, suggest };
    })
}) {
    static readonly layer = Layer.effect(LinkEvidenceService, LinkEvidenceService.make);
}

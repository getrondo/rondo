import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    PersonIdSchema,
    SessionIdSchema,
    AliasKindEnum,
    AliasResolutionEnum,
    type LineupEntryIdType,
    type AliasIdType,
    type SessionIdType,
    type CommunityIdType,
    type PersonIdType
} from '@rondo/contracts';
import { DbService, lineupEntry, personAlias, EntryResolutionEnum } from '@rondo/db';
import { and, eq, sql, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { RosterService } from '../../lineup/service/roster.service.ts';
import { PersonService } from '../../person/service/person.service.ts';
import { maxGapDays } from '../constant/max-gap-days.constant.ts';
import { firstAliasPerPerson } from '../util/first-alias-per-person.util.ts';
import { indexVotes } from '../util/index-votes.util.ts';
import { isOpen } from '../util/is-open.util.ts';
import { matchSegments } from '../util/match-segments.util.ts';
import { sharedAssignments } from '../util/shared-assignments.util.ts';
import { withLinks } from '../util/with-links.util.ts';

import { AliasService } from './alias.service.ts';
import { LinkEvidenceService } from './link-evidence.service.ts';

import type { LinkEvidenceInterface } from '../interface/link-evidence.interface.ts';

type LinkDecisions = Parameters<typeof sharedAssignments>[1];

const ExtendedSchema = Schema.Struct({ rows: Schema.Array(Schema.Struct({ session_id: SessionIdSchema, person_id: PersonIdSchema })) });

const entriesIn = (evidence: LinkEvidenceInterface, aliasId: AliasIdType, sessionIds: readonly SessionIdType[]) => {
    const sessions = new Set(sessionIds);

    return evidence.entries.filter(entry => entry.aliasId === aliasId && isOpen(entry) && sessions.has(entry.sessionId));
};

const withoutMain = (evidence: LinkEvidenceInterface): LinkEvidenceInterface => ({
    ...evidence,
    entries: evidence.entries.map(entry => (entry.isMain ? Object.assign(entry, { resolvedBy: EntryResolutionEnum.ALIAS }) : entry))
});

export class VoteLinkService extends Context.Service<VoteLinkService>()('@rondo/core/VoteLinkService', {
    make: Effect.gen(function* () {
        const rosterService = yield* RosterService;
        const db = yield* DbService;
        const personService = yield* PersonService;
        const aliasService = yield* AliasService;
        const linkEvidenceService = yield* LinkEvidenceService;

        const release = Effect.fn('VoteLinkService.release')(function* (communityId: CommunityIdType) {
            const inCommunity = sql`select id from identity.person_alias where community_id = ${communityId}::uuid`;

            yield* db
                .update(personAlias)
                .set({ personId: personAlias.guestPersonId, resolution: AliasResolutionEnum.UNRESOLVED })
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.resolution, AliasResolutionEnum.VOTE)));
            yield* db
                .update(personAlias)
                .set({ kind: AliasKindEnum.NICKNAME, personId: personAlias.guestPersonId })
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.kind, AliasKindEnum.PLACEHOLDER)));
            const linked = yield* db
                .select({ personId: lineupEntry.personId, sessionId: lineupEntry.sessionId })
                .from(lineupEntry)
                .where(and(eq(lineupEntry.resolvedBy, EntryResolutionEnum.VOTE), sql`${lineupEntry.aliasId} in (${inCommunity})`));
            yield* db
                .update(lineupEntry)
                .set({
                    resolvedBy: EntryResolutionEnum.GUEST,
                    personId: sql`(select alias.person_id from identity.person_alias alias where alias.id = ${lineupEntry.aliasId})`
                })
                .where(and(eq(lineupEntry.resolvedBy, EntryResolutionEnum.VOTE), sql`${lineupEntry.aliasId} in (${inCommunity})`));

            yield* rosterService.sync([...new Set(linked.map(({ sessionId }) => sessionId))]);

            return linked.flatMap(({ personId }) => (isDefined(personId) ? [personId] : []));
        });

        const assignEntries = Effect.fn('VoteLinkService.assignEntries')(function* (
            entryIds: readonly LineupEntryIdType[],
            personId: PersonIdType
        ) {
            if (isNotEmptyArray(entryIds)) {
                yield* db
                    .update(lineupEntry)
                    .set({ personId, resolvedBy: EntryResolutionEnum.VOTE })
                    .where(inArray(lineupEntry.id, [...entryIds]));
            }
        });

        const linkNicknames = Effect.fn('VoteLinkService.linkNicknames')(function* (
            evidence: LinkEvidenceInterface,
            decisions: LinkDecisions,
            { communityId, isMain }: { readonly communityId: CommunityIdType; readonly isMain: boolean }
        ) {
            const open = yield* linkEvidenceService.openAliases(communityId);
            const confirmed = yield* db
                .select({ personId: personAlias.personId })
                .from(personAlias)
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.resolution, AliasResolutionEnum.CONFIRMED)));
            const taken = new Set(confirmed.map(({ personId }) => personId));
            const index = indexVotes(evidence);
            const results = [...evidence.timelines.keys()]
                .filter(aliasId => open.has(aliasId))
                .map(aliasId => Object.assign(matchSegments(index, aliasId), { aliasId }));
            const candidates = results
                .flatMap(({ matches }) => matches)
                .filter(
                    ({ aliasId, personId, sessionIds }) =>
                        !taken.has(personId) &&
                        !decisions.hasOtherNickname(aliasId, personId) &&
                        !decisions.isRejected(aliasId, personId, sessionIds)
                );
            const allowed = new Set(firstAliasPerPerson(candidates));
            const touched: SessionIdType[] = [];
            const linked = new Map<LineupEntryIdType, PersonIdType>();
            let aliases = 0;
            let segmentLinks = 0;

            for (const { aliasId, segments, matches } of results) {
                const kept = matches.filter(match => allowed.has(match));
                const alias = open.get(aliasId);
                const [first] = kept;
                const assigned = new Map(
                    kept.flatMap(({ personId, sessionIds }) =>
                        entriesIn(evidence, aliasId, sessionIds).flatMap(({ id, personId: current }) =>
                            isDefined(current) ? [[id, personId] as const] : []
                        )
                    )
                );
                const agreed =
                    isMain &&
                    kept.length === segments &&
                    evidence.entries
                        .filter(
                            entry =>
                                entry.aliasId === aliasId && entry.resolvedBy !== EntryResolutionEnum.MANUAL && isDefined(entry.personId)
                        )
                        .every(entry => (assigned.get(entry.id) ?? entry.personId) === first?.personId);

                for (const { personId, sessionIds } of kept) {
                    const entries = entriesIn(evidence, aliasId, sessionIds).filter(entry => isDefined(entry.personId));

                    for (const { id } of entries) {
                        linked.set(id, personId);
                    }

                    if (!agreed) {
                        segmentLinks += 1;
                        touched.push(...entries.map(({ sessionId }) => sessionId));
                        yield* assignEntries(
                            entries.map(({ id }) => id),
                            personId
                        );
                    }
                }

                if (isDefined(alias) && isDefined(first) && agreed) {
                    aliases += 1;
                    yield* aliasService.assign({
                        alias,
                        personId: first.personId,
                        resolution: AliasResolutionEnum.VOTE,
                        resolvedBy: EntryResolutionEnum.VOTE
                    });
                }
            }

            yield* rosterService.sync([...new Set(touched)]);
            yield* personService.refreshNames([...allowed].map(({ personId }) => personId));

            return { aliases, segments: segmentLinks, linked };
        });

        const linkSharedNickname = Effect.fn('VoteLinkService.linkSharedNickname')(function* (
            evidence: LinkEvidenceInterface,
            decisions: LinkDecisions,
            aliasId: AliasIdType
        ) {
            const assignments = sharedAssignments(evidence, decisions, aliasId);
            for (const { entry, personId } of assignments) {
                yield* assignEntries([entry.id], personId);
            }

            yield* rosterService.sync([...new Set(assignments.map(({ entry }) => entry.sessionId))]);

            return new Map(assignments.map(({ entry, personId }) => [entry.id, personId]));
        });

        const linkChats = Effect.fn('VoteLinkService.linkChats')(function* (communityId: CommunityIdType, isMain: boolean) {
            const everything = yield* linkEvidenceService.load(communityId, isMain);
            const loaded = isMain ? everything : withoutMain(everything);
            const decisions = yield* linkEvidenceService.decisions(communityId);
            const { aliases, segments, linked } = yield* linkNicknames(loaded, decisions, { communityId, isMain });
            const open = yield* linkEvidenceService.openAliases(communityId);
            const shared = [...open.values()]
                .filter(({ kind }) => kind === AliasKindEnum.PLACEHOLDER)
                .toSorted((left, right) => right.occurrences - left.occurrences || left.aliasNorm.localeCompare(right.aliasNorm));
            let evidence = withLinks(loaded, linked);
            let sharedEntries = 0;

            for (const { id } of shared) {
                const assigned = yield* linkSharedNickname(evidence, decisions, id);
                evidence = withLinks(evidence, assigned);
                sharedEntries += assigned.size;
            }

            return { aliases, segments, sharedEntries };
        });

        const extendLinks = Effect.fn('VoteLinkService.extendLinks')(function* (communityId: CommunityIdType) {
            const result = yield* db.execute(sql`
        with linked as (
            select entry.alias_id, entry.person_id, game.local_date
            from play.lineup_entry entry
            join scheduling.session game on game.id = entry.session_id
            join identity.person_alias alias on alias.id = entry.alias_id and alias.kind = 'nickname'
            where game.community_id = ${communityId}::uuid and entry.chat_id is null and not entry.is_guest
                and entry.person_id is not null and entry.resolved_by in ('alias', 'vote')
        ), near as (
            select entry.id, entry.session_id, entry.team_ordinal, entry.position, game.local_date, entry.alias_id,
                (select person_id from linked where linked.alias_id = entry.alias_id
                    and linked.local_date between game.local_date - ${maxGapDays}::int and game.local_date order by local_date desc limit 1) as before,
                (select person_id from linked where linked.alias_id = entry.alias_id
                    and linked.local_date between game.local_date and game.local_date + ${maxGapDays}::int order by local_date limit 1) as after
            from play.lineup_entry entry
            join scheduling.session game on game.id = entry.session_id
            where game.community_id = ${communityId}::uuid and entry.chat_id is not null and not entry.is_guest and entry.resolved_by = 'guest'
        ), chosen as (
            select distinct on (near.session_id, coalesce(before, after)) near.id, coalesce(before, after) as person_id
            from near
            where coalesce(before, after) = coalesce(after, before)
                and not exists (
                    select 1 from play.lineup_entry listed where listed.session_id = near.session_id and listed.person_id = coalesce(before, after)
                )
                and not exists (
                    select 1 from identity.alias_link link where link.alias_id = near.alias_id and link.person_id = coalesce(before, after)
                        and link.status = 'rejected' and link.during @> near.local_date
                )
            order by near.session_id, coalesce(before, after), near.team_ordinal, near.position
        )
        update play.lineup_entry entry set person_id = chosen.person_id, resolved_by = 'alias'
        from chosen where entry.id = chosen.id
        returning entry.session_id, entry.person_id
    `);
            const { rows } = yield* Schema.decodeUnknownEffect(ExtendedSchema)(result);

            yield* rosterService.sync([...new Set(rows.map(row => row.session_id))]);
            yield* personService.refreshNames(rows.map(row => row.person_id));

            return rows.length;
        });

        const link = Effect.fn('VoteLinkService.link')(function* (communityId: CommunityIdType, hasOtherChats: boolean) {
            const main = yield* linkChats(communityId, true);

            if (!hasOtherChats) {
                return { ...main, extended: 0, others: 0 };
            }

            const extended = yield* extendLinks(communityId);
            const others = yield* linkChats(communityId, false);

            return { ...main, extended, others: others.segments + others.sharedEntries };
        });

        return { release, link };
    })
}) {
    static readonly layer = Layer.effect(VoteLinkService, VoteLinkService.make);
}

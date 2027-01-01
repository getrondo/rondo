import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    PersonIdSchema,
    type LineupEntryIdType,
    type AliasIdType,
    type CommunityIdType,
    type PersonIdType,
    AliasKindEnum,
    AliasLinkStatusEnum,
    AliasResolutionEnum,
    RecordSourceEnum,
    VoteChoiceEnum
} from '@rondo/contracts';
import { requireStored, DbService, lineupEntry, personAlias, session, person, EntryResolutionEnum } from '@rondo/db';
import { and, asc, eq, sql, ne, desc, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { RosterService } from '../../lineup/service/roster.service.ts';
import { AliasDecisionService } from '../../person/service/alias-decision.service.ts';
import { PersonService } from '../../person/service/person.service.ts';
import { latestVotes } from '../../post/util/latest-votes.util.ts';
import { aliasResolution } from '../util/alias-resolution.util.ts';

import { AliasService } from './alias.service.ts';

import type { AliasType } from '../../person/type/alias.type.ts';

type LineupEntry = typeof lineupEntry.$inferSelect;

interface AliasTarget {
    readonly communityId: CommunityIdType;
    readonly aliasId: AliasIdType;
    readonly actorPersonId: PersonIdType | null;
}

interface EntryTarget {
    readonly communityId: CommunityIdType;
    readonly entryId: LineupEntryIdType;
    readonly actorPersonId: PersonIdType | null;
}

const decodeCandidates = Schema.decodeUnknownSync(Schema.Array(PersonIdSchema));

export class AliasLinkService extends Context.Service<AliasLinkService>()('@rondo/core/AliasLinkService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const personService = yield* PersonService;
        const aliasDecisionService = yield* AliasDecisionService;
        const auditService = yield* AuditService;
        const rosterService = yield* RosterService;
        const aliasService = yield* AliasService;

        const guestPersonOf = Effect.fn('AliasLinkService.guestPersonOf')(function* (alias: AliasType) {
            if (isDefined(alias.guestPersonId)) {
                return alias.guestPersonId;
            }

            const [created] = yield* db
                .insert(person)
                .values({ displayName: alias.alias, source: RecordSourceEnum.IMPORT })
                .returning({ id: person.id });
            const guestPersonId = yield* requireStored(created?.id);
            yield* db.update(personAlias).set({ guestPersonId }).where(eq(personAlias.id, alias.id));

            return guestPersonId;
        });

        const requireAlias = Effect.fn('AliasLinkService.requireAlias')(function* (communityId: CommunityIdType, aliasId: AliasIdType) {
            const [alias] = yield* db
                .select()
                .from(personAlias)
                .where(and(eq(personAlias.communityId, communityId), sql`${personAlias.id}::text = ${aliasId}`));

            return isDefined(alias) ? alias : yield* ActionFailedError.make({ failure: { code: 'nickname_not_found' } });
        });

        const requirePerson = Effect.fn('AliasLinkService.requirePerson')(function* (communityId: CommunityIdType, personId: PersonIdType) {
            if (!(yield* personService.belongTo(communityId, [personId]))) {
                return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
            }

            return personId;
        });

        const linkAlias = Effect.fn('AliasLinkService.linkAlias')(function* (input: AliasTarget & { readonly personId: PersonIdType }) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const alias = yield* requireAlias(input.communityId, input.aliasId);

                    if (alias.kind === AliasKindEnum.PLACEHOLDER) {
                        return yield* ActionFailedError.make({ failure: { code: 'nickname_shared' } });
                    }

                    yield* requirePerson(input.communityId, input.personId);
                    const [conflict] = yield* db
                        .select({ id: lineupEntry.id })
                        .from(lineupEntry)
                        .where(
                            and(
                                eq(lineupEntry.personId, input.personId),
                                sql`${lineupEntry.aliasId} is distinct from ${alias.id}::uuid`,
                                sql`exists (select 1 from play.lineup_entry named where named.session_id = ${lineupEntry.sessionId} and named.alias_id = ${alias.id}::uuid and not named.is_guest)`
                            )
                        )
                        .limit(1);

                    if (isDefined(conflict)) {
                        return yield* ActionFailedError.make({ failure: { code: 'same_lineup' } });
                    }

                    yield* aliasDecisionService.requireNoOtherPeriod(alias, input.personId);
                    yield* guestPersonOf(alias);
                    yield* aliasDecisionService.record({
                        alias,
                        personId: input.personId,
                        status: AliasLinkStatusEnum.APPROVED,
                        actorPersonId: input.actorPersonId
                    });
                    yield* aliasService.assign({
                        alias,
                        personId: input.personId,
                        resolution: AliasResolutionEnum.CONFIRMED,
                        resolvedBy: EntryResolutionEnum.ALIAS
                    });
                    yield* auditService.record({
                        ...input,
                        action: 'alias.link',
                        entityType: 'alias',
                        entityId: alias.id,
                        diff: { from: alias.personId, to: input.personId }
                    });

                    return input.personId;
                })
            );
        });

        const unlinkAlias = Effect.fn('AliasLinkService.unlinkAlias')(function* (input: AliasTarget) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const alias = yield* requireAlias(input.communityId, input.aliasId);
                    const linked = yield* aliasDecisionService.linkedPersonsOf(alias);
                    const [only, ...others] = linked;

                    if (isNotEmptyArray(others)) {
                        return yield* ActionFailedError.make({ failure: { code: 'nickname_periods' } });
                    }

                    if (isDefined(only)) {
                        yield* aliasDecisionService.record({
                            alias,
                            personId: only,
                            status: AliasLinkStatusEnum.REJECTED,
                            actorPersonId: input.actorPersonId
                        });
                    }

                    const personId = alias.kind === AliasKindEnum.PLACEHOLDER ? null : yield* guestPersonOf(alias);
                    yield* aliasService.assign({
                        alias,
                        personId,
                        resolution: AliasResolutionEnum.GUEST,
                        resolvedBy: EntryResolutionEnum.GUEST
                    });
                    yield* auditService.record({
                        ...input,
                        action: 'alias.unlink',
                        entityType: 'alias',
                        entityId: alias.id,
                        diff: { from: alias.personId, to: personId }
                    });

                    return alias.id;
                })
            );
        });

        const requireEntry = Effect.fn('AliasLinkService.requireEntry')(function* ({ communityId, entryId }: EntryTarget) {
            const [found] = yield* db
                .select({ entry: lineupEntry, alias: personAlias })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .leftJoin(personAlias, eq(personAlias.id, lineupEntry.aliasId))
                .where(
                    and(sql`${lineupEntry.id}::text = ${entryId}`, eq(session.communityId, communityId), eq(lineupEntry.isGuest, false))
                );

            return isDefined(found) ? found : yield* ActionFailedError.make({ failure: { code: 'entry_not_found' } });
        });

        const isInLineup = Effect.fn('AliasLinkService.isInLineup')(function* (entry: LineupEntry, personId: PersonIdType) {
            const rows = yield* db
                .select({ id: lineupEntry.id })
                .from(lineupEntry)
                .where(and(eq(lineupEntry.sessionId, entry.sessionId), eq(lineupEntry.personId, personId), ne(lineupEntry.id, entry.id)));

            return isNotEmptyArray(rows);
        });

        const assignEntry = Effect.fn('AliasLinkService.assignEntry')(function* (
            target: EntryTarget,
            entry: LineupEntry,
            change: {
                readonly personId: PersonIdType | null;
                readonly resolvedBy: LineupEntry['resolvedBy'];
                readonly action: 'entry.link' | 'entry.unlink';
            }
        ) {
            const { action, ...values } = change;

            yield* db.update(lineupEntry).set(values).where(eq(lineupEntry.id, entry.id));
            yield* rosterService.alignGuests(target.communityId);
            yield* rosterService.sync([entry.sessionId]);
            yield* personService.refreshNames([entry.personId, change.personId].filter(personId => isDefined(personId)));
            yield* auditService.record({
                ...target,
                action,
                entityType: 'lineup_entry',
                entityId: entry.id,
                diff: { from: entry.personId, to: change.personId }
            });

            return entry.id;
        });

        const linkEntry = Effect.fn('AliasLinkService.linkEntry')(function* (input: EntryTarget & { readonly personId: PersonIdType }) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const { entry } = yield* requireEntry(input);
                    yield* requirePerson(input.communityId, input.personId);

                    if (yield* isInLineup(entry, input.personId)) {
                        return yield* ActionFailedError.make({ failure: { code: 'same_lineup' } });
                    }

                    return yield* assignEntry(input, entry, {
                        personId: input.personId,
                        resolvedBy: EntryResolutionEnum.MANUAL,
                        action: 'entry.link'
                    });
                })
            );
        });

        const unlinkEntry = Effect.fn('AliasLinkService.unlinkEntry')(function* (input: EntryTarget) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const { entry, alias } = yield* requireEntry(input);

                    const isAutomatic = entry.resolvedBy === EntryResolutionEnum.VOTE || entry.resolvedBy === EntryResolutionEnum.ALIAS;

                    if (entry.resolvedBy !== EntryResolutionEnum.MANUAL && !isAutomatic) {
                        return yield* ActionFailedError.make({ failure: { code: 'entry_not_linked' } });
                    }

                    const automatic = isAutomatic ? alias?.guestPersonId : alias?.personId;
                    const personId = alias?.kind === AliasKindEnum.PLACEHOLDER ? null : (automatic ?? null);
                    const isTaken = isDefined(personId) && (yield* isInLineup(entry, personId));
                    const automaticResolution = isDefined(alias) ? aliasResolution(alias) : EntryResolutionEnum.GUEST;

                    return yield* assignEntry(input, entry, {
                        personId: isTaken ? null : personId,
                        resolvedBy: isAutomatic ? EntryResolutionEnum.MANUAL : automaticResolution,
                        action: 'entry.unlink'
                    });
                })
            );
        });

        const reviewEntries = Effect.fn('AliasLinkService.reviewEntries')(function* (communityId: CommunityIdType, limit: number) {
            const vote = latestVotes(db);
            const unlisted = sql`not exists (
        select 1 from play.lineup_entry listed where listed.session_id = ${lineupEntry.sessionId} and listed.person_id = ${vote.personId}
    )`;

            return yield* db
                .select({
                    entryId: lineupEntry.id,
                    sessionId: lineupEntry.sessionId,
                    localDate: session.localDate,
                    raw: lineupEntry.raw,
                    aliasId: lineupEntry.aliasId,
                    resolvedBy: lineupEntry.resolvedBy,
                    shared: sql<boolean>`coalesce(${personAlias.kind} = 'placeholder', false)`,
                    occurrences: personAlias.occurrences,
                    isTeamUndecided: lineupEntry.isTeamUndecided,
                    candidatePersonIds:
                        sql`coalesce(array_agg(${vote.personId}::text) filter (where ${vote.personId} is not null and ${unlisted}), '{}')`.mapWith(
                            decodeCandidates
                        )
                })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .leftJoin(personAlias, eq(personAlias.id, lineupEntry.aliasId))
                .leftJoin(vote, and(eq(vote.sessionId, lineupEntry.sessionId), eq(vote.choice, VoteChoiceEnum.YES)))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        eq(lineupEntry.isGuest, false),
                        inArray(lineupEntry.resolvedBy, [EntryResolutionEnum.GUEST, EntryResolutionEnum.VOTE])
                    )
                )
                .groupBy(lineupEntry.id, session.localDate, personAlias.id)
                .orderBy(asc(lineupEntry.resolvedBy), desc(personAlias.occurrences), desc(session.localDate))
                .limit(limit);
        });

        return { requireAlias, linkAlias, unlinkAlias, linkEntry, unlinkEntry, reviewEntries };
    })
}) {
    static readonly layer = Layer.effect(AliasLinkService, AliasLinkService.make);
}

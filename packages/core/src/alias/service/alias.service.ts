import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    AliasKindEnum,
    AliasLinkStatusEnum,
    AliasResolutionEnum,
    RecordSourceEnum,
    type LineupEntryIdType,
    type CommunityIdType,
    type PersonIdType
} from '@rondo/contracts';
import { DbService, aliasLink, lineupEntry, personAlias, session, person, telegramAccount, EntryResolutionEnum } from '@rondo/db';
import { and, asc, eq, isNotNull, notInArray, sql, isNull, ne, inArray, count, gte } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { insertMany } from '../../@generic/util/insert-many.util.ts';
import { RosterService } from '../../lineup/service/roster.service.ts';
import { PersonService } from '../../person/service/person.service.ts';

import type { AliasType } from '../../person/type/alias.type.ts';
import type { DirectoryInterface } from '../interface/directory.interface.ts';
import type { SeenAliasInterface } from '../interface/seen-alias.interface.ts';

interface EnsureAliasesInput {
    readonly communityId: CommunityIdType;
    readonly source: RecordSourceEnum.BOT | RecordSourceEnum.IMPORT;
    readonly aliases: readonly SeenAliasInterface[];
}

interface AliasAssignment {
    readonly alias: AliasType;
    readonly personId: PersonIdType | null;
    readonly resolution: AliasType['resolution'];
    readonly resolvedBy: EntryResolutionEnum.ALIAS | EntryResolutionEnum.VOTE | EntryResolutionEnum.GUEST;
}

const fixed = [EntryResolutionEnum.MANUAL, EntryResolutionEnum.ACCOUNT, EntryResolutionEnum.HANDLE] as const;

const minRepeats = 2;

export class AliasService extends Context.Service<AliasService>()('@rondo/core/AliasService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const rosterService = yield* RosterService;
        const personService = yield* PersonService;

        const directory = Effect.fn('AliasService.directory')(function* (communityId: CommunityIdType) {
            const accounts = yield* db.select().from(telegramAccount);
            const aliases = yield* db.select().from(personAlias).where(eq(personAlias.communityId, communityId));

            return {
                personIdByAccount: new Map(
                    accounts.flatMap(({ tgUserId, personId }) => (isDefined(personId) ? [[tgUserId, personId] as const] : []))
                ),
                accountByHandle: new Map(
                    accounts.flatMap(({ tgUserId, username }) => (isDefined(username) ? [[username.toLowerCase(), tgUserId] as const] : []))
                ),
                aliasByNorm: new Map(aliases.map(alias => [alias.aliasNorm, alias]))
            } satisfies DirectoryInterface;
        });

        const ensure = Effect.fn('AliasService.ensure')(function* ({ communityId, source, aliases }: EnsureAliasesInput) {
            yield* insertMany(aliases, batch =>
                db
                    .insert(personAlias)
                    .values(
                        batch.map(({ personName, ...seen }) => ({
                            ...seen,
                            communityId,
                            resolution: seen.kind === AliasKindEnum.SELF ? AliasResolutionEnum.CONFIRMED : AliasResolutionEnum.UNRESOLVED
                        }))
                    )
                    .onConflictDoUpdate({
                        target: [personAlias.communityId, personAlias.aliasNorm],
                        set: {
                            ...(source === RecordSourceEnum.IMPORT ? { alias: sql`excluded.alias` } : {}),
                            firstSeenAt: sql`least(${personAlias.firstSeenAt}, excluded.first_seen_at)`,
                            lastSeenAt: sql`greatest(${personAlias.lastSeenAt}, excluded.last_seen_at)`
                        }
                    })
            );

            const withoutPerson = yield* db
                .select({ id: personAlias.id, alias: personAlias.alias, aliasNorm: personAlias.aliasNorm })
                .from(personAlias)
                .where(
                    and(
                        eq(personAlias.communityId, communityId),
                        isNull(personAlias.personId),
                        ne(personAlias.kind, AliasKindEnum.PLACEHOLDER)
                    )
                );
            const personNames = new Map(aliases.map(({ aliasNorm, personName }) => [aliasNorm, personName]));

            if (isNotEmptyArray(withoutPerson)) {
                const guests = yield* db
                    .insert(person)
                    .values(withoutPerson.map(({ alias, aliasNorm }) => ({ displayName: personNames.get(aliasNorm) ?? alias, source })))
                    .returning({ id: person.id });

                for (const [index, { id }] of withoutPerson.entries()) {
                    const personId = guests[index]?.id;
                    yield* db.update(personAlias).set({ personId, guestPersonId: personId }).where(eq(personAlias.id, id));
                }
            }
        });

        const countOccurrences = Effect.fn('AliasService.countOccurrences')(function* (communityId: CommunityIdType) {
            yield* db
                .update(personAlias)
                .set({
                    occurrences: sql`(select count(*) from play.lineup_entry entry where entry.alias_id = ${personAlias.id} and not entry.is_guest)`
                })
                .where(eq(personAlias.communityId, communityId));
        });

        const markShared = Effect.fn('AliasService.markShared')(function* (communityId: CommunityIdType) {
            const repeated = db
                .select({ aliasId: lineupEntry.aliasId, sessionId: lineupEntry.sessionId })
                .from(lineupEntry)
                .innerJoin(personAlias, eq(personAlias.id, lineupEntry.aliasId))
                .where(
                    and(
                        eq(personAlias.communityId, communityId),
                        eq(personAlias.kind, AliasKindEnum.NICKNAME),
                        eq(lineupEntry.isGuest, false),
                        isNull(lineupEntry.chatId)
                    )
                )
                .groupBy(lineupEntry.aliasId, lineupEntry.sessionId)
                .having(gte(count(), minRepeats))
                .as('repeated');
            const rows = yield* db
                .select({ aliasId: repeated.aliasId })
                .from(repeated)
                .groupBy(repeated.aliasId)
                .having(gte(count(), minRepeats));
            const aliasIds = rows.flatMap(({ aliasId }) => aliasId ?? []);

            if (!isNotEmptyArray(aliasIds)) {
                return;
            }

            yield* db
                .update(personAlias)
                .set({
                    kind: AliasKindEnum.PLACEHOLDER,
                    personId: null,
                    resolution: sql`case when ${personAlias.resolution} = 'guest' then ${personAlias.resolution} else 'unresolved' end`
                })
                .where(inArray(personAlias.id, aliasIds));
            const entries = yield* db
                .update(lineupEntry)
                .set({ personId: null, resolvedBy: EntryResolutionEnum.GUEST })
                .where(and(inArray(lineupEntry.aliasId, aliasIds), ne(lineupEntry.resolvedBy, EntryResolutionEnum.MANUAL)))
                .returning({ sessionId: lineupEntry.sessionId });
            yield* rosterService.sync([...new Set(entries.map(({ sessionId }) => sessionId))]);
        });

        const assign = Effect.fn('AliasService.assign')(function* ({ alias, personId, resolution, resolvedBy }: AliasAssignment) {
            const placed = [
                ...(alias.kind === AliasKindEnum.PLACEHOLDER ? [] : [isNotNull(lineupEntry.personId)]),
                ...(resolvedBy === EntryResolutionEnum.VOTE
                    ? [ne(lineupEntry.resolvedBy, EntryResolutionEnum.ALIAS), isNull(lineupEntry.chatId)]
                    : [])
            ];

            const former = yield* db
                .selectDistinct({ personId: lineupEntry.personId })
                .from(lineupEntry)
                .where(eq(lineupEntry.aliasId, alias.id));
            const formerPersonIds = [alias.personId, ...former.map(entry => entry.personId)];

            yield* db.update(personAlias).set({ personId, resolution }).where(eq(personAlias.id, alias.id));
            const entries = yield* db
                .update(lineupEntry)
                .set({ personId, resolvedBy })
                .where(
                    and(
                        eq(lineupEntry.aliasId, alias.id),
                        eq(lineupEntry.isGuest, false),
                        ne(lineupEntry.resolvedBy, EntryResolutionEnum.MANUAL),
                        ...placed
                    )
                )
                .returning({ sessionId: lineupEntry.sessionId });
            yield* rosterService.alignGuests(alias.communityId);
            yield* rosterService.sync([...new Set(entries.map(entry => entry.sessionId))]);
            yield* personService.refreshNames([...formerPersonIds, personId].filter(id => isDefined(id)));
        });

        // One player is named once per game: fixed entries first, then approvals from the narrowest, then everything else
        const applyApproved = Effect.fn('AliasService.applyApproved')(function* (communityId: CommunityIdType) {
            const inScope = and(eq(session.communityId, communityId), eq(lineupEntry.isGuest, false));
            const columns = {
                id: lineupEntry.id,
                sessionId: lineupEntry.sessionId,
                personId: lineupEntry.personId,
                resolvedBy: lineupEntry.resolvedBy
            };
            const approvals = yield* db
                .select({ ...columns, approved: aliasLink.personId, aliasId: aliasLink.aliasId })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .innerJoin(
                    aliasLink,
                    and(
                        eq(aliasLink.aliasId, lineupEntry.aliasId),
                        eq(aliasLink.status, AliasLinkStatusEnum.APPROVED),
                        sql`${aliasLink.during} @> ${session.localDate}`
                    )
                )
                .where(and(inScope, notInArray(lineupEntry.resolvedBy, [...fixed])))
                .orderBy(
                    sql`upper(${aliasLink.during}) - lower(${aliasLink.during}) nulls last`,
                    asc(aliasLink.personId),
                    asc(aliasLink.aliasId),
                    asc(lineupEntry.teamOrdinal),
                    asc(lineupEntry.position)
                );
            const named = yield* db
                .select({
                    ...columns,
                    guestPersonId: sql<
                        string | null
                    >`case when ${personAlias.kind} <> 'placeholder' then ${personAlias.guestPersonId} end`.mapWith(
                        personAlias.guestPersonId
                    )
                })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .leftJoin(personAlias, eq(personAlias.id, lineupEntry.aliasId))
                .where(and(inScope, isNotNull(lineupEntry.personId)));
            const isFixed = new Set<string>(fixed);
            const playing = new Set(named.filter(row => isFixed.has(row.resolvedBy)).map(row => `${row.sessionId}|${row.personId}`));
            const pinned = new Map<LineupEntryIdType, (typeof approvals)[number]>();

            const blocked = new Set<LineupEntryIdType>();
            const slots = new Map(approvals.map(row => [row.id, `${row.sessionId}|${row.aliasId}`]));
            const isOnlySlot = (id: LineupEntryIdType) => [...slots].every(([other, slot]) => other === id || slot !== slots.get(id));

            for (const row of approvals) {
                const player = `${row.sessionId}|${row.approved}`;

                if (pinned.has(row.id) || blocked.has(row.id)) {
                    continue;
                }

                if (!playing.has(player)) {
                    playing.add(player);
                    pinned.set(row.id, row);
                } else if (isOnlySlot(row.id)) {
                    // A wider approval must not take the slot, votes still may
                    blocked.add(row.id);
                }
            }

            const changed = [...pinned.values()].filter(
                row => row.personId !== row.approved || row.resolvedBy !== EntryResolutionEnum.ALIAS
            );
            const displaced = named.filter(
                row =>
                    !isFixed.has(row.resolvedBy) &&
                    !pinned.has(row.id) &&
                    (playing.has(`${row.sessionId}|${row.personId}`) ||
                        (blocked.has(row.id) && row.resolvedBy === EntryResolutionEnum.ALIAS))
            );
            const updates = [
                ...changed.map(row => sql`(${row.id}::uuid, ${row.approved}::uuid, 'alias'::play.entry_resolution)`),
                ...displaced.map(
                    row =>
                        sql`(${row.id}::uuid, ${row.guestPersonId === row.personId ? null : row.guestPersonId}::uuid, 'guest'::play.entry_resolution)`
                )
            ];

            yield* insertMany(updates, batch =>
                db.execute(sql`
            update play.lineup_entry entry set person_id = change.person_id, resolved_by = change.resolved_by
            from (values ${sql.join(batch, sql`, `)}) change (id, person_id, resolved_by) where entry.id = change.id
        `)
            );
            yield* rosterService.sync([...new Set([...changed, ...displaced].map(row => row.sessionId))]);
            yield* personService.refreshNames(
                [...changed.map(row => row.approved), ...[...changed, ...displaced].map(row => row.personId)].filter(id => isDefined(id))
            );

            return changed.length;
        });

        return { directory, ensure, countOccurrences, markShared, assign, applyApproved };
    })
}) {
    static readonly layer = Layer.effect(AliasService, AliasService.make);
}

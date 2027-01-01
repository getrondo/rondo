import { isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { type CommunityIdType, type PersonIdType, AliasResolutionEnum, RecordSourceEnum } from '@rondo/contracts';
import { person, requireStored, DbService, membership, attendance, personAlias, session, telegramAccount } from '@rondo/db';
import { sql, and, inArray, isNull, ne, type SQL, eq, ilike, or, desc } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';

import { TelegramAccountService } from './telegram-account.service.ts';

const nickname = sql`(
    select linked.alias from play.lineup_entry entry join identity.person_alias linked on linked.id = entry.alias_id
    where entry.person_id = ${person.id} and entry.resolved_by in ('alias', 'vote', 'manual') and linked.kind not in ('self', 'placeholder')
    group by linked.id, linked.alias order by count(*) desc, linked.alias limit 1
)`;

const telegramName = sql`(
    select nullif(concat_ws(' ', account.first_name, nullif(account.last_name, '')), '') from identity.telegram_account account
    where account.person_id = ${person.id}
    order by (concat_ws(' ', account.first_name, nullif(account.last_name, '')) = ${person.displayName}) desc, account.last_seen_at desc limit 1
)`;

const currentName = sql`coalesce(${nickname}, ${telegramName}, ${person.displayName})`;

const renamedByAdmin = sql`exists (
    select 1 from audit.log entry where entry.action = 'person.rename' and entry.entity_id = ${person.id}::text
)`;

interface PersonMatch {
    readonly personId: PersonIdType;
    readonly name: string;
    readonly aliases: readonly string[];
    readonly telegramUsername: string | null;
    readonly games: number;
}

const inCommunity = (communityId: CommunityIdType): SQL =>
    sql`(exists (select 1 from ${membership} where ${membership.personId} = ${person.id} and ${membership.communityId} = ${communityId})
        or exists (select 1 from identity.person_alias known where known.person_id = ${person.id} and known.community_id = ${communityId}))`;

export class PersonService extends Context.Service<PersonService>()('@rondo/core/PersonService', {
    make: Effect.gen(function* () {
        const gamePostService = yield* GamePostService;
        const db = yield* DbService;
        const auditService = yield* AuditService;
        const telegramAccountService = yield* TelegramAccountService;

        const refreshNames = Effect.fn('PersonService.refreshNames')(function* (personIds: readonly PersonIdType[]) {
            if (isNotEmptyArray(personIds)) {
                const renamed = yield* db
                    .update(person)
                    .set({ displayName: currentName })
                    .where(
                        and(
                            inArray(person.id, [...new Set(personIds)]),
                            ne(person.source, RecordSourceEnum.MANUAL),
                            ne(person.displayName, currentName),
                            isNull(person.anonymizedAt),
                            sql`not ${renamedByAdmin}`
                        )
                    )
                    .returning({ id: person.id });
                if (isNotEmptyArray(renamed)) {
                    yield* gamePostService.invalidateNames(renamed.map(({ id }) => id));
                }
            }
        });

        const belongTo = Effect.fn('PersonService.belongTo')(function* (communityId: CommunityIdType, personIds: readonly PersonIdType[]) {
            const wanted = [...new Set(personIds)];

            if (!isNotEmptyArray(wanted)) {
                return true;
            }

            const found = yield* db
                .select({ id: person.id })
                .from(person)
                .where(and(inArray(person.id, wanted), isNull(person.mergedIntoPersonId), inCommunity(communityId)));

            return found.length === wanted.length;
        });

        const search = Effect.fn('PersonService.search')(function* (communityId: CommunityIdType, query: string, limit: number) {
            const pattern = `%${query.trim()}%`;
            const normalized = `%${normalizeAlias(query)}%`;
            const rows = yield* db
                .select({
                    personId: person.id,
                    name: person.displayName,
                    aliases: sql<
                        string[]
                    >`coalesce(array_agg(distinct ${personAlias.alias}) filter (where ${personAlias.alias} is not null), '{}')`,
                    telegramUsername: sql<string | null>`max(${telegramAccount.username})`,
                    games: sql<number>`(select count(*)::int from ${attendance} join ${session} on ${session.id} = ${attendance.sessionId} where ${attendance.personId} = ${person.id} and ${session.communityId} = ${communityId})`
                })
                .from(person)
                .leftJoin(personAlias, and(eq(personAlias.personId, person.id), eq(personAlias.communityId, communityId)))
                .leftJoin(telegramAccount, eq(telegramAccount.personId, person.id))
                .where(
                    and(
                        isNull(person.mergedIntoPersonId),
                        inCommunity(communityId),
                        or(
                            ilike(person.displayName, pattern),
                            ilike(personAlias.aliasNorm, normalized),
                            ilike(telegramAccount.username, pattern)
                        )
                    )
                )
                .groupBy(person.id, person.displayName)
                .limit(limit);

            return rows.toSorted((left, right) => right.games - left.games) satisfies PersonMatch[];
        });

        const unresolvedAliases = Effect.fn('PersonService.unresolvedAliases')(function* (communityId: CommunityIdType, limit: number) {
            return yield* db
                .select({
                    aliasId: personAlias.id,
                    alias: personAlias.alias,
                    personId: personAlias.personId,
                    occurrences: personAlias.occurrences,
                    shared: sql<boolean>`${personAlias.kind} = 'placeholder'`
                })
                .from(personAlias)
                .where(
                    and(
                        eq(personAlias.communityId, communityId),
                        inArray(personAlias.resolution, [
                            AliasResolutionEnum.UNRESOLVED,
                            AliasResolutionEnum.SUGGESTED,
                            AliasResolutionEnum.GUEST
                        ])
                    )
                )
                .orderBy(desc(personAlias.occurrences))
                .limit(limit);
        });

        const create = Effect.fn('PersonService.create')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly displayName: string;
            readonly actorPersonId: PersonIdType | null;
        }) {
            const displayName = input.displayName.trim();

            if (!isNotEmptyString(displayName)) {
                return yield* ActionFailedError.make({ failure: { code: 'name_empty' } });
            }

            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [created] = yield* db
                        .insert(person)
                        .values({ displayName, source: RecordSourceEnum.MANUAL })
                        .returning({ id: person.id });
                    const personId = yield* requireStored(created?.id);
                    yield* telegramAccountService.ensureMembership(input.communityId, personId);
                    yield* auditService.record({
                        communityId: input.communityId,
                        actorPersonId: input.actorPersonId,
                        action: 'person.create',
                        entityType: 'person',
                        entityId: personId
                    });

                    return personId;
                })
            );
        });

        const rename = Effect.fn('PersonService.rename')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly personId: PersonIdType;
            readonly displayName: string;
            readonly actorPersonId: PersonIdType | null;
        }) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const renamed = yield* db
                        .update(person)
                        .set({ displayName: input.displayName })
                        .where(and(eq(person.id, input.personId), isNull(person.anonymizedAt)))
                        .returning({ id: person.id });

                    if (!isNotEmptyArray(renamed)) {
                        return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
                    }

                    yield* gamePostService.invalidateNames([input.personId]);
                    return yield* auditService.record({
                        communityId: input.communityId,
                        actorPersonId: input.actorPersonId,
                        action: 'person.rename',
                        entityType: 'person',
                        entityId: input.personId
                    });
                })
            );
        });

        const namesOf = Effect.fn('PersonService.namesOf')(function* (personIds: readonly PersonIdType[]) {
            const rows = isNotEmptyArray(personIds)
                ? yield* db
                      .select({ personId: person.id, name: person.displayName })
                      .from(person)
                      .where(inArray(person.id, [...personIds]))
                : [];

            return new Map(rows.map(row => [row.personId, row.name]));
        });

        return { refreshNames, belongTo, search, unresolvedAliases, create, rename, namesOf };
    })
}) {
    static readonly layer = Layer.effect(PersonService, PersonService.make);
}

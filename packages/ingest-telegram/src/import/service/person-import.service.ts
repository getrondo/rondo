import { isNotEmptyString, isDefined } from '@rnw-community/shared';
import {
    AliasKindEnum,
    AliasResolutionEnum,
    MembershipStatusEnum,
    RecordSourceEnum,
    type PersonIdType,
    type CommunityIdType
} from '@rondo/contracts';
import {
    NicknameMaskService,
    AliasService,
    insertMany,
    chunks,
    isErasedKey,
    erasedKey,
    aliasesIn,
    type TelegramSnapshotInterface,
    type DirectoryInterface
} from '@rondo/core';
import {
    requireStored,
    DbService,
    telegramAccount,
    person,
    membership,
    telegramAuthor,
    personAlias,
    lineupEntry,
    aliasLink,
    teamMember,
    attendance
} from '@rondo/db';
import { sql, inArray, eq, isNotNull, and, isNull, not, notExists } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { ImportPlanInterface } from '../../plan/interface/import-plan.interface.ts';
import type { LoadContextInterface } from '../interface/load-context.interface.ts';

const unnamed = 'Deleted account';

const collectAccounts = ({ plan, snapshot }: LoadContextInterface) => {
    const factById = new Map(plan.facts.accounts.map(fact => [fact.userId, fact]));
    const ids = new Set([...factById.keys(), ...(snapshot?.votes ?? []).map(vote => vote.userId)]);

    return [...ids].flatMap(userId => {
        const fact = factById.get(userId);
        const user = snapshot?.users.get(userId);

        return user?.bot === true
            ? []
            : [
                  {
                      tgUserId: BigInt(userId),
                      firstName: [user?.first, fact?.displayName].find(name => isNotEmptyString(name)) ?? unnamed,
                      lastName: isNotEmptyString(user?.last) ? user.last : null,
                      username: isNotEmptyString(user?.username) ? user.username : null,
                      firstSeenAt: fact?.firstSeenAt,
                      lastSeenAt: fact?.lastSeenAt,
                      member: user?.member === true
                  }
              ];
    });
};

export class PersonImportService extends Context.Service<PersonImportService>()('@rondo/ingest-telegram/PersonImportService', {
    make: Effect.gen(function* () {
        const nicknameMaskService = yield* NicknameMaskService;
        const db = yield* DbService;
        const aliasService = yield* AliasService;

        const loadAccounts = Effect.fn('PersonImportService.loadAccounts')(function* (context: LoadContextInterface) {
            const { communityId, snapshot } = context;
            const accounts = collectAccounts(context);

            const owners = yield* db
                .select({ tgUserId: telegramAccount.tgUserId, username: telegramAccount.username })
                .from(telegramAccount);
            const ownerOf = new Map(
                owners.flatMap(({ tgUserId, username }) => (isDefined(username) ? [[username.toLowerCase(), tgUserId] as const] : []))
            );

            for (const { tgUserId, username } of accounts) {
                if (isDefined(username) && !ownerOf.has(username.toLowerCase())) {
                    ownerOf.set(username.toLowerCase(), tgUserId);
                }
            }

            yield* insertMany(accounts, batch =>
                db
                    .insert(telegramAccount)
                    .values(
                        batch.map(({ member, username, ...account }) =>
                            Object.assign(account, {
                                username: ownerOf.get(username?.toLowerCase() ?? '') === account.tgUserId ? username : null
                            })
                        )
                    )
                    .onConflictDoUpdate({
                        target: telegramAccount.tgUserId,
                        set: {
                            firstSeenAt: sql`least(${telegramAccount.firstSeenAt}, excluded.first_seen_at)`,
                            lastSeenAt: sql`greatest(${telegramAccount.lastSeenAt}, excluded.last_seen_at)`,
                            firstName: sql`case when ${telegramAccount.firstName} in ('', ${unnamed}) then excluded.first_name else ${telegramAccount.firstName} end`,
                            lastName: sql`coalesce(${telegramAccount.lastName}, excluded.last_name)`,
                            username: sql`coalesce(${telegramAccount.username}, excluded.username)`
                        }
                    })
            );

            const stored = yield* db
                .select()
                .from(telegramAccount)
                .where(
                    inArray(
                        telegramAccount.tgUserId,
                        accounts.map(account => account.tgUserId)
                    )
                );
            const personIdByAccount = new Map(stored.map(row => [row.tgUserId, row.personId]));

            for (const batch of chunks(stored.filter(row => !isDefined(row.personId)))) {
                const people = yield* db
                    .insert(person)
                    .values(
                        batch.map(({ firstName, lastName }) => ({
                            displayName: [firstName, lastName].filter(part => isNotEmptyString(part)).join(' '),
                            source: RecordSourceEnum.IMPORT
                        }))
                    )
                    .returning({ id: person.id });

                const created = yield* requireStored(people.length === batch.length ? people : null);
                for (const [tgUserId, personId] of Arr.zipWith(batch, created, (account, row) => [account.tgUserId, row.id] as const)) {
                    personIdByAccount.set(tgUserId, personId);
                    yield* db
                        .update(telegramAccount)
                        .set({ personId })
                        .where(sql`${telegramAccount.tgUserId} = ${tgUserId}`);
                }
            }

            if (isDefined(snapshot)) {
                const activeByPerson = new Map<PersonIdType, boolean>();

                for (const { tgUserId, member } of accounts) {
                    const personId = yield* requireStored(personIdByAccount.get(tgUserId));
                    activeByPerson.set(personId, member || activeByPerson.get(personId) === true);
                }

                yield* insertMany([...activeByPerson], batch =>
                    db
                        .insert(membership)
                        .values(
                            batch.map(([personId, active]) => ({
                                communityId,
                                personId,
                                status: active ? MembershipStatusEnum.ACTIVE : MembershipStatusEnum.LEFT
                            }))
                        )
                        .onConflictDoNothing()
                );
            }

            return accounts.length;
        });

        const maskErased = Effect.fn('PersonImportService.maskErased')(function* (
            communityId: CommunityIdType,
            plan: ImportPlanInterface,
            snapshot: TelegramSnapshotInterface | undefined
        ) {
            const accounts = yield* db
                .select({ tgUserId: telegramAccount.tgUserId })
                .from(telegramAccount)
                .innerJoin(person, eq(person.id, telegramAccount.personId))
                .where(isNotNull(person.anonymizedAt));
            const authors = yield* db
                .select({ key: telegramAuthor.displayName })
                .from(telegramAuthor)
                .where(and(eq(telegramAuthor.communityId, communityId), isErasedKey(telegramAuthor.displayName)));
            const lineups = yield* nicknameMaskService.maskLineups(
                communityId,
                plan.sessions.flatMap(({ lineup }) => (isDefined(lineup) ? [lineup] : []))
            );
            const lineupOf = new Map(lineups.map(lineup => [lineup.messageId, lineup]));
            const ids = new Set(accounts.map(({ tgUserId }) => Number(tgUserId)));
            const names = new Set(plan.facts.accounts.filter(({ userId }) => ids.has(userId)).map(({ displayName }) => displayName));

            // An earlier name of an erased account, stored by an import without ids
            yield* db
                .delete(telegramAuthor)
                .where(
                    and(
                        eq(telegramAuthor.communityId, communityId),
                        isNull(telegramAuthor.tgUserId),
                        isNull(telegramAuthor.personId),
                        inArray(telegramAuthor.displayName, [...names])
                    )
                );
            const keys = new Set(authors.map(({ key }) => key));

            return {
                plan: {
                    ...plan,
                    sessions: plan.sessions.map(planned =>
                        isDefined(planned.lineup) ? { ...planned, lineup: lineupOf.get(planned.lineup.messageId) } : planned
                    ),
                    facts: {
                        ...plan.facts,
                        authors: plan.facts.authors.filter(
                            ({ displayName }) => !names.has(displayName) && !keys.has(erasedKey(communityId, displayName))
                        )
                    }
                },
                snapshot: isDefined(snapshot)
                    ? { ...snapshot, users: new Map([...snapshot.users].filter(([id]) => !ids.has(id))) }
                    : snapshot
            };
        });

        const insertPeople = Effect.fn('PersonImportService.insertPeople')(function* (
            context: LoadContextInterface,
            directory: DirectoryInterface
        ) {
            const { communityId, config, plan } = context;
            const lineups = plan.sessions.map(({ lineup }) => lineup).filter(lineup => isDefined(lineup));
            const aliases = aliasesIn(lineups, directory, config.organizers[0] ?? 'Organizer');

            yield* aliasService.ensure({ communityId, source: RecordSourceEnum.IMPORT, aliases });

            const selfNorm = aliases.find(({ kind }) => kind === AliasKindEnum.SELF)?.aliasNorm ?? '';
            const [self] = yield* db
                .select({ personId: personAlias.personId })
                .from(personAlias)
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.aliasNorm, selfNorm)));

            yield* insertMany(plan.facts.authors, batch =>
                db
                    .insert(telegramAuthor)
                    .values(
                        batch.map(author => ({
                            communityId,
                            displayName: author.displayName,
                            personId: isDefined(self) && author.displayName === config.organizers[0] ? self.personId : null,
                            messageCount: author.messageCount,
                            firstSeenAt: author.firstSeenAt,
                            lastSeenAt: author.lastSeenAt
                        }))
                    )
                    .onConflictDoUpdate({
                        target: [telegramAuthor.communityId, telegramAuthor.displayName],
                        set: {
                            personId: sql`coalesce(${telegramAuthor.personId}, excluded.person_id)`,
                            messageCount: sql`excluded.message_count`,
                            firstSeenAt: sql`excluded.first_seen_at`,
                            lastSeenAt: sql`excluded.last_seen_at`
                        }
                    })
            );

            return aliases.length;
        });

        const removeUnusedNicknames = Effect.fn('PersonImportService.removeUnusedNicknames')(function* (communityId: CommunityIdType) {
            const removed = yield* db
                .delete(personAlias)
                .where(
                    and(
                        eq(personAlias.communityId, communityId),
                        inArray(personAlias.resolution, [AliasResolutionEnum.SUGGESTED, AliasResolutionEnum.UNRESOLVED]),
                        not(isErasedKey(personAlias.aliasNorm)),
                        notExists(db.select().from(lineupEntry).where(eq(lineupEntry.aliasId, personAlias.id))),
                        notExists(db.select().from(aliasLink).where(eq(aliasLink.aliasId, personAlias.id))),
                        notExists(db.select().from(teamMember).where(eq(teamMember.personId, personAlias.personId))),
                        notExists(db.select().from(attendance).where(eq(attendance.personId, personAlias.personId)))
                    )
                )
                .returning({ id: personAlias.id });

            return removed.length;
        });

        return { maskErased, loadAccounts, insertPeople, removeUnusedNicknames };
    })
}) {
    static readonly layer = Layer.effect(PersonImportService, PersonImportService.make);
}

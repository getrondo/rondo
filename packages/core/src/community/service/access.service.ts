import { isEmptyArray, isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { DbService, community, person, roleGrant, telegramAccount, RoleEnum } from '@rondo/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { personLocale } from '../../person/util/person-locale.util.ts';

import type { CommunityIdType, PersonIdType } from '@rondo/contracts';

const adminRoles = [RoleEnum.OWNER, RoleEnum.ORGANIZER] as const;

const parseIds = (raw: string): ReadonlySet<bigint> =>
    new Set(
        raw
            .split(',')
            .map(part => part.trim())
            .filter(part => /^\d+$/u.test(part))
            .map(BigInt)
    );

export class AccessService extends Context.Service<AccessService>()('@rondo/core/AccessService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const configuredOwners = yield* Config.String('RONDO_OWNER_TG_USER_IDS').pipe(Config.withDefault(''));
        const ownerTgUserIds = parseIds(configuredOwners);

        const communityIdsOf = Effect.fn('AccessService.communityIdsOf')(function* (tgUserId: bigint) {
            if (ownerTgUserIds.has(tgUserId)) {
                const all = yield* db.select({ id: community.id }).from(community);

                return all.map(row => row.id);
            }

            const rows = yield* db
                .selectDistinct({ communityId: roleGrant.communityId })
                .from(roleGrant)
                .innerJoin(telegramAccount, eq(telegramAccount.personId, roleGrant.personId))
                .where(and(eq(telegramAccount.tgUserId, tgUserId), inArray(roleGrant.role, adminRoles), sql`${roleGrant.valid} @> now()`));

            return rows.map(row => row.communityId);
        });

        const isAdminOf = Effect.fn('AccessService.isAdminOf')(function* (tgUserId: bigint, communityId: CommunityIdType) {
            const ids = yield* communityIdsOf(tgUserId);

            return ids.includes(communityId);
        });

        const grant = Effect.fn('AccessService.grant')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly personId: PersonIdType;
            readonly grantedBy: PersonIdType | null;
        }) {
            const existing = yield* db
                .select({ id: roleGrant.id })
                .from(roleGrant)
                .where(
                    and(
                        eq(roleGrant.communityId, input.communityId),
                        eq(roleGrant.personId, input.personId),
                        eq(roleGrant.role, RoleEnum.ORGANIZER),
                        sql`${roleGrant.valid} @> now()`
                    )
                );

            if (isEmptyArray(existing)) {
                yield* db.insert(roleGrant).values({
                    communityId: input.communityId,
                    personId: input.personId,
                    role: RoleEnum.ORGANIZER,
                    grantedBy: input.grantedBy
                });
            }
        });

        const adminPersonIds = Effect.fn('AccessService.adminPersonIds')(function* (communityId: CommunityIdType) {
            const granted = yield* db
                .select({ personId: roleGrant.personId })
                .from(roleGrant)
                .where(and(eq(roleGrant.communityId, communityId), inArray(roleGrant.role, adminRoles), sql`${roleGrant.valid} @> now()`));
            const owners = isEmptyArray([...ownerTgUserIds])
                ? []
                : yield* db
                      .select({ personId: telegramAccount.personId })
                      .from(telegramAccount)
                      .where(inArray(telegramAccount.tgUserId, [...ownerTgUserIds]));

            return new Set([...granted, ...owners].map(row => row.personId).filter(personId => isDefined(personId)));
        });

        const recipientsOf = Effect.fn('AccessService.recipientsOf')(function* (tgUserIds: readonly bigint[]) {
            const known = isNotEmptyArray(tgUserIds)
                ? yield* db
                      .select({
                          tgUserId: telegramAccount.tgUserId,
                          preferredLocale: person.preferredLocale,
                          languageCode: telegramAccount.languageCode
                      })
                      .from(telegramAccount)
                      .leftJoin(person, eq(person.id, telegramAccount.personId))
                      .where(inArray(telegramAccount.tgUserId, [...tgUserIds]))
                : [];

            return tgUserIds.map(tgUserId => {
                const row = known.find(entry => entry.tgUserId === tgUserId);
                return { tgUserId, locale: personLocale(row?.preferredLocale, row?.languageCode) };
            });
        });

        return { ownerTgUserIds, communityIdsOf, isAdminOf, grant, adminPersonIds, recipientsOf };
    })
}) {
    static readonly layer = Layer.effect(AccessService, AccessService.make);
}

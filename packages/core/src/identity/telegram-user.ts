import { isDefined, isEmptyArray, isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { resolveLocale, type MembershipStatusEnum } from '@rondo/contracts';
import { person, telegramAccount } from '@rondo/db/schema/identity.schema';
import { membership } from '@rondo/db/schema/org.schema';
import { Db } from '@rondo/db/service/db.service';
import { and, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { invalidateNames } from '../record/mark-post-stale';

import { releaseUsernames } from './release-usernames';

export interface TelegramUser {
    readonly id: bigint;
    readonly firstName: string;
    readonly lastName?: string;
    readonly username?: string;
    readonly languageCode?: string;
}

export const displayNameOf = (user: TelegramUser): string =>
    [user.firstName, user.lastName].filter(part => isNotEmptyString(part)).join(' ');

export const upsertTelegramUser = Effect.fn('Core.upsertTelegramUser')(function* (user: TelegramUser) {
    const db = yield* Db;

    return yield* db.transaction(transaction =>
        Effect.gen(function* () {
            const [before] = yield* transaction
                .select({ firstName: telegramAccount.firstName, lastName: telegramAccount.lastName })
                .from(telegramAccount)
                .where(eq(telegramAccount.tgUserId, user.id))
                .for('update');
            const [erased] = yield* transaction
                .select({ id: person.id })
                .from(person)
                .innerJoin(telegramAccount, eq(telegramAccount.personId, person.id))
                .where(and(eq(telegramAccount.tgUserId, user.id), isNotNull(person.anonymizedAt)));

            if (isDefined(erased)) {
                return erased.id;
            }

            yield* releaseUsernames(isNotEmptyString(user.username) ? [user.username] : []);
            const [account] = yield* transaction
                .insert(telegramAccount)
                .values({
                    tgUserId: user.id,
                    username: user.username,
                    firstName: user.firstName,
                    lastName: user.lastName,
                    languageCode: user.languageCode
                })
                .onConflictDoUpdate({
                    target: telegramAccount.tgUserId,
                    set: {
                        username: user.username ?? null,
                        firstName: user.firstName,
                        lastName: user.lastName ?? null,
                        languageCode: sql`coalesce(excluded.language_code, ${telegramAccount.languageCode})`,
                        lastSeenAt: sql`now()`
                    }
                })
                .returning({ personId: telegramAccount.personId });

            if (isDefined(account?.personId)) {
                if (isDefined(before)) {
                    const previousName = [before.firstName, before.lastName].filter(part => isNotEmptyString(part)).join(' ');
                    const renamed = yield* transaction
                        .update(person)
                        .set({ displayName: displayNameOf(user) })
                        .where(
                            and(
                                eq(person.id, account.personId),
                                eq(person.displayName, previousName),
                                ne(person.displayName, displayNameOf(user))
                            )
                        )
                        .returning({ id: person.id });
                    if (isNotEmptyArray(renamed)) {
                        yield* invalidateNames([account.personId]);
                    }
                }

                return account.personId;
            }

            const [created] = yield* transaction
                .insert(person)
                .values({ displayName: displayNameOf(user), locale: resolveLocale(user.languageCode), source: 'bot' })
                .returning({ id: person.id });
            const personId = created?.id ?? '';
            yield* transaction.update(telegramAccount).set({ personId }).where(eq(telegramAccount.tgUserId, user.id));

            return personId;
        })
    );
});

export const ensureMembership = Effect.fn('Core.ensureMembership')(function* (communityId: string, personId: string) {
    const db = yield* Db;
    const joinedAt = yield* DateTime.nowAsDate;

    yield* db.insert(membership).values({ communityId, personId, joinedAt }).onConflictDoNothing();
});

export const syncMember = Effect.fn('Core.syncMember')(function* (
    communityId: string,
    user: TelegramUser,
    presence: `${MembershipStatusEnum}`
) {
    const db = yield* Db;
    const personId = yield* upsertTelegramUser(user);
    const now = yield* DateTime.nowAsDate;
    const leftAt = presence === 'active' ? null : now;

    yield* db
        .insert(membership)
        .values({ communityId, personId, joinedAt: now, status: presence, leftAt })
        .onConflictDoUpdate({
            target: [membership.communityId, membership.personId],
            set: { status: presence, leftAt },
            setWhere: ne(membership.status, presence)
        });

    return personId;
});

export const personIdOfTelegramUser = Effect.fn('Core.personIdOfTelegramUser')(function* (tgUserId: bigint) {
    const db = yield* Db;
    const [row] = yield* db
        .select({ personId: telegramAccount.personId })
        .from(telegramAccount)
        .where(eq(telegramAccount.tgUserId, tgUserId));

    return row?.personId ?? null;
});

export const accountNamesOf = Effect.fn('Core.accountNamesOf')(function* (tgUserIds: readonly bigint[]) {
    const db = yield* Db;

    if (isEmptyArray(tgUserIds)) {
        return new Map<string, string>();
    }

    const rows = yield* db
        .select({ tgUserId: telegramAccount.tgUserId, name: person.displayName })
        .from(telegramAccount)
        .innerJoin(person, eq(person.id, telegramAccount.personId))
        .where(inArray(telegramAccount.tgUserId, [...tgUserIds]));

    return new Map(rows.map(row => [String(row.tgUserId), row.name]));
});

export const rememberLanguage = Effect.fn('Core.rememberLanguage')(function* (tgUserId: bigint, languageCode: string | undefined) {
    const db = yield* Db;

    if (!isNotEmptyString(languageCode)) {
        return;
    }

    yield* db
        .update(telegramAccount)
        .set({ languageCode })
        .where(and(eq(telegramAccount.tgUserId, tgUserId), sql`${telegramAccount.languageCode} is distinct from ${languageCode}`));
});

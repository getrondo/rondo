import { isNotEmptyArray, isNotEmptyString, isDefined, isEmptyArray } from '@rnw-community/shared';
import {
    resolveLocale,
    type LocaleEnum,
    MembershipStatusEnum,
    RecordSourceEnum,
    type CommunityIdType,
    type PersonIdType
} from '@rondo/contracts';
import { requireStored, DbService, telegramAccount, person, membership } from '@rondo/db';
import { inArray, sql, eq, ne, and, isNull, isNotNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { storedLocale } from '../../@generic/constant/stored-locale.constant.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { displayNameOf } from '../util/display-name-of.util.ts';
import { personLocale } from '../util/person-locale.util.ts';

import type { TelegramUserInterface } from '../interface/telegram-user.interface.ts';

const activeAccount = (tgUserId: bigint) =>
    and(eq(telegramAccount.tgUserId, tgUserId), eq(person.id, telegramAccount.personId), isNull(person.anonymizedAt));

export class TelegramAccountService extends Context.Service<TelegramAccountService>()('@rondo/core/TelegramAccountService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const gamePostService = yield* GamePostService;

        const releaseUsernames = Effect.fn('TelegramAccountService.releaseUsernames')(function* (usernames: readonly string[]) {
            if (isNotEmptyArray(usernames)) {
                yield* db
                    .update(telegramAccount)
                    .set({ username: null })
                    .where(
                        inArray(
                            sql`lower(${telegramAccount.username})`,
                            usernames.map(name => name.toLowerCase())
                        )
                    );
            }
        });

        const upsert = Effect.fn('TelegramAccountService.upsert')(function* (user: TelegramUserInterface) {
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
                    const [returned] = yield* transaction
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

                    const account = yield* requireStored(returned);
                    if (isDefined(account.personId)) {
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
                                yield* gamePostService.invalidateNames([account.personId]);
                            }
                        }

                        return account.personId;
                    }

                    const locale = storedLocale[resolveLocale(user.languageCode)];
                    const [created] = yield* transaction
                        .insert(person)
                        .values({ displayName: displayNameOf(user), locale, source: RecordSourceEnum.BOT })
                        .returning({ id: person.id });
                    const personId = yield* requireStored(created?.id);
                    yield* transaction.update(telegramAccount).set({ personId }).where(eq(telegramAccount.tgUserId, user.id));

                    return personId;
                })
            );
        });

        const ensureMembership = Effect.fn('TelegramAccountService.ensureMembership')(function* (
            communityId: CommunityIdType,
            personId: PersonIdType
        ) {
            const joinedAt = yield* DateTime.nowAsDate;

            yield* db.insert(membership).values({ communityId, personId, joinedAt }).onConflictDoNothing();
        });

        const syncMember = Effect.fn('TelegramAccountService.syncMember')(function* (
            communityId: CommunityIdType,
            user: TelegramUserInterface,
            presence: MembershipStatusEnum
        ) {
            const personId = yield* upsert(user);
            const now = yield* DateTime.nowAsDate;
            const leftAt = presence === MembershipStatusEnum.ACTIVE ? null : now;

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

        const personIdOf = Effect.fn('TelegramAccountService.personIdOf')(function* (tgUserId: bigint) {
            const [row] = yield* db
                .select({ personId: telegramAccount.personId })
                .from(telegramAccount)
                .where(eq(telegramAccount.tgUserId, tgUserId));

            return row?.personId ?? null;
        });

        const namesOf = Effect.fn('TelegramAccountService.namesOf')(function* (tgUserIds: readonly bigint[]) {
            if (isEmptyArray(tgUserIds)) {
                return new Map<PersonIdType, string>();
            }

            const rows = yield* db
                .select({ tgUserId: telegramAccount.tgUserId, name: person.displayName })
                .from(telegramAccount)
                .innerJoin(person, eq(person.id, telegramAccount.personId))
                .where(inArray(telegramAccount.tgUserId, [...tgUserIds]));

            return new Map(rows.map(row => [String(row.tgUserId), row.name]));
        });

        const localeOf = Effect.fn('TelegramAccountService.localeOf')(function* (
            tgUserId: bigint,
            languageCode: string | null | undefined
        ) {
            const [row] = yield* db
                .select({ preferredLocale: person.preferredLocale, languageCode: telegramAccount.languageCode })
                .from(telegramAccount)
                .leftJoin(person, eq(person.id, telegramAccount.personId))
                .where(eq(telegramAccount.tgUserId, tgUserId));

            return personLocale(row?.preferredLocale, languageCode ?? row?.languageCode);
        });

        const chooseLanguage = Effect.fn('TelegramAccountService.chooseLanguage')(function* (tgUserId: bigint, locale: LocaleEnum) {
            yield* db.update(person).set({ preferredLocale: storedLocale[locale] }).from(telegramAccount).where(activeAccount(tgUserId));
        });

        const setMemories = Effect.fn('TelegramAccountService.setMemories')(function* (tgUserId: bigint, allowMemories: boolean) {
            const [saved] = yield* db
                .update(person)
                .set({ allowMemories })
                .from(telegramAccount)
                .where(activeAccount(tgUserId))
                .returning({ id: person.id });

            return isDefined(saved);
        });

        const rememberLanguage = Effect.fn('TelegramAccountService.rememberLanguage')(function* (
            tgUserId: bigint,
            languageCode: string | undefined
        ) {
            if (!isNotEmptyString(languageCode)) {
                return;
            }

            yield* db
                .update(telegramAccount)
                .set({ languageCode })
                .from(person)
                .where(
                    and(
                        eq(telegramAccount.tgUserId, tgUserId),
                        eq(telegramAccount.personId, person.id),
                        isNull(person.anonymizedAt),
                        sql`${telegramAccount.languageCode} is distinct from ${languageCode}`
                    )
                );
        });

        return { upsert, ensureMembership, syncMember, personIdOf, namesOf, localeOf, chooseLanguage, rememberLanguage, setMemories };
    })
}) {
    static readonly layer = Layer.effect(TelegramAccountService, TelegramAccountService.make);
}

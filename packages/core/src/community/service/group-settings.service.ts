import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { type CommunityIdType, CommunitySettingsSchema, type GroupsFileSchema } from '@rondo/contracts';
import { community, DbService, telegramChat, person, telegramAccount, pendingAction, PendingActionStatusEnum } from '@rondo/db';
import { eq, sql, isNull, and, ne } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { PersonService } from '../../person/service/person.service.ts';
import { TelegramAccountService } from '../../person/service/telegram-account.service.ts';
import { personLocale } from '../../person/util/person-locale.util.ts';

import { AccessService } from './access.service.ts';

import type { KnownChatType } from '../type/known-chat.type.ts';

const decodeSettings = Schema.decodeUnknownEffect(CommunitySettingsSchema.mapFields(Struct.pick(['groups'])));

interface GroupSettingsRow {
    readonly communityId: CommunityIdType;
    readonly settings: unknown;
}

const chatsIn = Effect.fn('GroupSettingsService.chatsIn')(function* ({ communityId, settings }: GroupSettingsRow) {
    return yield* decodeSettings(settings).pipe(
        Effect.map(({ groups }): readonly KnownChatType[] => groups?.chats ?? []),
        Effect.catch(() => Effect.logWarning('community_groups_invalid', { communityId }).pipe(Effect.as([])))
    );
});

const allChats = Effect.fn('GroupSettingsService.allChats')(function* (rows: readonly GroupSettingsRow[]) {
    const chats: KnownChatType[] = [];

    for (const row of rows) {
        const entries = yield* chatsIn(row);
        chats.push(...entries);
    }

    return chats;
});

const supergroupsFrom = -1_000_000_000_000;

const refused = (code: 'chat_not_linked' | 'not_admin' | 'person_not_found') => ActionFailedError.make({ failure: { code } });

export class GroupSettingsService extends Context.Service<GroupSettingsService>()('@rondo/core/GroupSettingsService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const telegramAccountService = yield* TelegramAccountService;
        const personService = yield* PersonService;
        const accessService = yield* AccessService;

        const knownChatsOf = Effect.fn('GroupSettingsService.knownChatsOf')(function* (communityId: CommunityIdType) {
            const [row] = yield* db
                .select({ communityId: community.id, settings: community.settings })
                .from(community)
                .where(eq(community.id, communityId));

            return isDefined(row) ? yield* chatsIn(row) : [];
        });

        // A basic group that becomes a supergroup shows up under a new id, sometimes before Telegram says so
        const isUpgrading = Effect.fn('GroupSettingsService.isUpgrading')(function* (title: string) {
            const known = yield* db.select({ communityId: community.id, settings: community.settings }).from(community);
            const linked = yield* db.select({ chatId: telegramChat.chatId, title: telegramChat.title }).from(telegramChat);

            const chats = yield* allChats(known);
            return [...chats, ...linked].some(chat => chat.title === title && Number(chat.chatId) > supergroupsFrom);
        });

        const findKnownChat = Effect.fn('GroupSettingsService.findKnownChat')(function* (chatId: number) {
            const [row] = yield* db
                .select({ communityId: community.id, settings: community.settings })
                .from(community)
                .where(
                    sql`${community.settings} #> '{groups,chats}' @> jsonb_build_array(jsonb_build_object('chatId', ${chatId}::bigint))`
                );
            if (!isDefined(row)) {
                return Option.none();
            }
            const chats = yield* chatsIn(row);
            const chat = chats.find(entry => entry.chatId === chatId);

            return isDefined(chat) ? Option.some({ communityId: row.communityId, chat }) : Option.none();
        });

        // One designated account, and only while it is an admin: another account of the same person is not the approver
        const approverOf = Effect.fn('GroupSettingsService.approverOf')(function* (communityId: CommunityIdType) {
            const [row] = yield* db
                .select({
                    tgUserId: telegramAccount.tgUserId,
                    preferredLocale: person.preferredLocale,
                    languageCode: telegramAccount.languageCode,
                    name: person.displayName,
                    communityName: community.name
                })
                .from(community)
                .innerJoin(telegramAccount, eq(telegramAccount.tgUserId, community.approverTgUserId))
                .innerJoin(person, eq(person.id, telegramAccount.personId))
                .where(and(eq(community.id, communityId), isNull(person.anonymizedAt)));

            if (!isDefined(row)) {
                return Option.none();
            }
            const ids = yield* accessService.communityIdsOf(row.tgUserId);
            return ids.includes(communityId)
                ? Option.some({
                      tgUserId: row.tgUserId,
                      name: row.name,
                      locale: personLocale(row.preferredLocale, row.languageCode),
                      ...(ids.length > 1 ? { communityName: row.communityName } : {})
                  })
                : Option.none();
        });

        const isApproverOf = Effect.fn('GroupSettingsService.isApproverOf')(function* (tgUserId: bigint, communityId: CommunityIdType) {
            return yield* approverOf(communityId).pipe(Effect.map(Option.exists(approver => approver.tgUserId === tgUserId)));
        });

        const foreignChats = Effect.fn('GroupSettingsService.foreignChats')(function* (
            communityId: CommunityIdType,
            chats: readonly KnownChatType[]
        ) {
            const others = yield* db
                .select({ communityId: community.id, settings: community.settings })
                .from(community)
                .where(ne(community.id, communityId));
            const linked = yield* db.select().from(telegramChat).where(ne(telegramChat.communityId, communityId));
            const configured = yield* allChats(others);
            const taken = new Set([...configured, ...linked].map(({ chatId }) => Number(chatId)));

            return chats.filter(({ chatId }) => taken.has(chatId));
        });

        const storeGroups = Effect.fn('GroupSettingsService.storeGroups')(function* ({
            slug,
            approverTgUserId,
            chats
        }: typeof GroupsFileSchema.Type) {
            const approver = BigInt(approverTgUserId);
            const [home] = yield* db.select().from(community).where(eq(community.slug, slug));
            const personId = yield* telegramAccountService.personIdOf(approver);

            if (!isDefined(home) || !isDefined(personId) || !(yield* personService.belongTo(home.id, [personId]))) {
                return yield* refused('person_not_found');
            }

            if (!(yield* accessService.communityIdsOf(approver)).includes(home.id)) {
                return yield* refused('not_admin');
            }

            const foreign = yield* foreignChats(home.id, chats);

            if (!isEmptyArray(foreign)) {
                return yield* refused('chat_not_linked');
            }

            yield* db
                .update(community)
                .set({
                    approverTgUserId: approver,
                    settings: sql`${community.settings} || jsonb_build_object('groups', ${JSON.stringify({ chats })}::jsonb)`
                })
                .where(eq(community.id, home.id));

            if (home.approverTgUserId !== approver) {
                yield* db
                    .update(pendingAction)
                    .set({ status: PendingActionStatusEnum.EXPIRED })
                    .where(
                        and(
                            eq(pendingAction.communityId, home.id),
                            eq(pendingAction.status, PendingActionStatusEnum.PROPOSED),
                            ne(pendingAction.approverTgUserId, approver)
                        )
                    );
            }

            return { chats: chats.length };
        });

        // One load at a time, whatever the community: a chat belongs to one of them
        const load = Effect.fn('GroupSettingsService.load')(function* (file: typeof GroupsFileSchema.Type) {
            return yield* db.withCommunityLock({ slug: '' }, db.withCommunityLock({ slug: file.slug }, storeGroups(file)));
        });

        return { knownChatsOf, isUpgrading, findKnownChat, approverOf, isApproverOf, load };
    })
}) {
    static readonly layer = Layer.effect(GroupSettingsService, GroupSettingsService.make);
}

import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, type LocaleEnum, CommunitySettingsSchema, resolveLocale, ChatPurposeEnum } from '@rondo/contracts';
import { community, DbService, telegramChat } from '@rondo/db';
import { eq, asc, inArray, and } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { storedLocale } from '../../@generic/constant/stored-locale.constant.ts';

import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { CommunityProfileInterface } from '../interface/community-profile.interface.ts';

const decodeSettings = Schema.decodeUnknownEffect(CommunitySettingsSchema.mapFields(Struct.pick(['ingest'])));

export class CommunityService extends Context.Service<CommunityService>()('@rondo/core/CommunityService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const profile = Effect.fn('CommunityService.profile')(function* (communityId: CommunityIdType) {
            const [row] = yield* db.select().from(community).where(eq(community.id, communityId));

            if (!isDefined(row)) {
                return Option.none<CommunityProfileInterface>();
            }

            const config = yield* decodeSettings(row.settings).pipe(
                Effect.map(settings => Option.fromNullishOr(settings.ingest)),
                Effect.catch(() => Effect.logWarning('community_ingest_invalid', { communityId }).pipe(Effect.as(Option.none())))
            );

            return Option.some({
                id: row.id,
                slug: row.slug,
                name: row.name,
                timezone: row.timezone,
                locale: resolveLocale(row.defaultLocale),
                config
            } satisfies CommunityProfileInterface);
        });

        const groupLocaleOf = Effect.fn('CommunityService.groupLocaleOf')(function* (communityId: CommunityIdType) {
            return yield* profile(communityId).pipe(
                Effect.map(Option.match({ onNone: () => resolveLocale(null), onSome: ({ locale }) => locale }))
            );
        });

        const setGroupLocale = Effect.fn('CommunityService.setGroupLocale')(function* (communityId: CommunityIdType, locale: LocaleEnum) {
            yield* db.update(community).set({ defaultLocale: storedLocale[locale] }).where(eq(community.id, communityId));
        });

        const findLinkedChat = Effect.fn('CommunityService.findLinkedChat')(function* (chatId: bigint) {
            const [row] = yield* db
                .select({
                    communityId: telegramChat.communityId,
                    topicId: telegramChat.topicId,
                    purpose: telegramChat.purpose,
                    title: telegramChat.title
                })
                .from(telegramChat)
                .where(eq(telegramChat.chatId, chatId));

            return Option.fromNullishOr(row);
        });

        // Linked groups, and whether the bot may write there
        const linkedChatsOf = Effect.fn('CommunityService.linkedChatsOf')(function* (communityId: CommunityIdType) {
            return yield* db
                .select({
                    chatId: telegramChat.chatId,
                    topicId: telegramChat.topicId,
                    title: telegramChat.title,
                    purpose: telegramChat.purpose,
                    isPosting: telegramChat.isPosting,
                    isMentioning: telegramChat.isMentioning
                })
                .from(telegramChat)
                .where(
                    and(
                        eq(telegramChat.communityId, communityId),
                        inArray(telegramChat.purpose, [ChatPurposeEnum.MAIN, ChatPurposeEnum.OTHER])
                    )
                )
                .orderBy(asc(telegramChat.purpose), asc(telegramChat.createdAt), asc(telegramChat.chatId));
        });

        const postingChatsOf = Effect.fn('CommunityService.postingChatsOf')(function* (communityId: CommunityIdType) {
            return yield* linkedChatsOf(communityId).pipe(Effect.map(chats => chats.filter(({ isPosting }) => isPosting)));
        });

        // The group of an action that names none: the main one, and never a stand-in for it
        const mainGroupOf = Effect.fn('CommunityService.mainGroupOf')(function* (communityId: CommunityIdType) {
            return yield* postingChatsOf(communityId).pipe(
                Effect.map(chats => Option.fromNullishOr(chats.find(({ purpose }) => purpose === ChatPurposeEnum.MAIN))),
                Effect.map(Option.map(({ chatId, topicId }): GroupTargetInterface => ({ chatId, topicId })))
            );
        });

        return { profile, setGroupLocale, groupLocaleOf, findLinkedChat, linkedChatsOf, postingChatsOf, mainGroupOf };
    })
}) {
    static readonly layer = Layer.effect(CommunityService, CommunityService.make);
}

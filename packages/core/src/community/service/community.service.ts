import { isDefined } from '@rnw-community/shared';
import { CommunitySettingsSchema, resolveLocale } from '@rondo/contracts';
import {
    community,
    DbService,
    telegramChat,
    lineupDelivery,
    pollForward,
    gamePost,
    telegramPoll,
    messageRef,
    importedPoll,
    lineupEntry,
    pendingAction,
    sourceRef
} from '@rondo/db';
import { eq, asc, inArray, and, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { CommunityProfileInterface } from '../interface/community-profile.interface.ts';

const decodeSettings = Schema.decodeUnknownEffect(CommunitySettingsSchema.mapFields(Struct.pick(['ingest'])));

export class CommunityService extends Context.Service<CommunityService>()('@rondo/core/CommunityService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const profile = Effect.fn('CommunityService.profile')(function* (communityId: string) {
            const [row] = yield* db.select().from(community).where(eq(community.id, communityId));

            if (!isDefined(row)) {
                return Option.none<CommunityProfileInterface>();
            }

            const config = yield* decodeSettings(row.settings).pipe(
                Effect.map(settings => Option.fromNullishOr(settings.ingest)),
                Effect.catch(() => Effect.logWarning('community_ingest_invalid').pipe(Effect.as(Option.none())))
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

        const groupLocaleOf = Effect.fn('CommunityService.groupLocaleOf')(function* (communityId: string) {
            return yield* profile(communityId).pipe(
                Effect.map(Option.match({ onNone: () => resolveLocale(null), onSome: ({ locale }) => locale }))
            );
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
        const linkedChatsOf = Effect.fn('CommunityService.linkedChatsOf')(function* (communityId: string) {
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
                .where(and(eq(telegramChat.communityId, communityId), inArray(telegramChat.purpose, ['main', 'other'])))
                .orderBy(asc(telegramChat.purpose), asc(telegramChat.createdAt), asc(telegramChat.chatId));
        });

        const postingChatsOf = Effect.fn('CommunityService.postingChatsOf')(function* (communityId: string) {
            return yield* linkedChatsOf(communityId).pipe(Effect.map(chats => chats.filter(({ isPosting }) => isPosting)));
        });

        // The group of an action that names none: the main one, and never a stand-in for it
        const mainGroupOf = Effect.fn('CommunityService.mainGroupOf')(function* (communityId: string) {
            return yield* postingChatsOf(communityId).pipe(
                Effect.map(chats => Option.fromNullishOr(chats.find(({ purpose }) => purpose === 'main'))),
                Effect.map(Option.map(({ chatId, topicId }): GroupTargetInterface => ({ chatId, topicId })))
            );
        });

        const moveImportedChat = Effect.fn('CommunityService.moveImportedChat')(function* (from: number, to: number) {
            yield* db.execute(sql`
        delete from ingest.source_ref old
        where old.chat_id = ${from}
          and exists (
              select 1 from ingest.source_ref kept
              where kept.chat_id = ${to} and kept.community_id = old.community_id and kept.message_id = old.message_id and kept.kind = old.kind
          )`);
            yield* db.update(sourceRef).set({ chatId: to }).where(eq(sourceRef.chatId, from));
            yield* db.update(importedPoll).set({ chatId: to }).where(eq(importedPoll.chatId, from));
            yield* db.update(lineupEntry).set({ chatId: to }).where(eq(lineupEntry.chatId, from));

            yield* db
                .update(pendingAction)
                .set({ payload: sql`replace(${pendingAction.payload}::text, ${`"${from}"`}, ${`"${to}"`})::jsonb` })
                .where(sql`position(${`"${from}"`} in ${pendingAction.payload}::text) > 0`);

            for (const path of ['{ingest,otherChats}', '{groups,chats}']) {
                yield* db
                    .update(community)
                    .set({
                        settings: sql`jsonb_set(${community.settings}, ${path}::text[], (
                    select jsonb_agg(case when (chat ->> 'chatId')::bigint = ${from}::bigint then chat || jsonb_build_object('chatId', ${to}::bigint) else chat end)
                    from jsonb_array_elements(${community.settings} #> ${path}::text[]) chat
                ))`
                    })
                    .where(
                        sql`${community.settings} #> ${path}::text[] @> jsonb_build_array(jsonb_build_object('chatId', ${from}::bigint))`
                    );
            }
        });

        const moveChat = Effect.fn('CommunityService.moveChat')(function* (from: bigint, to: bigint) {
            yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [taken] = yield* db.select({ chatId: telegramChat.chatId }).from(telegramChat).where(eq(telegramChat.chatId, to));

                    yield* isDefined(taken)
                        ? db.delete(telegramChat).where(eq(telegramChat.chatId, from))
                        : db.update(telegramChat).set({ chatId: to, kind: 'supergroup' }).where(eq(telegramChat.chatId, from));
                    yield* db.execute(sql`
                delete from comms.message_ref old
                where old.chat_id = ${from}
                  and exists (select 1 from comms.message_ref kept where kept.chat_id = ${to} and kept.message_id = old.message_id)`);
                    yield* moveImportedChat(Number(from), Number(to));
                    yield* db.update(messageRef).set({ chatId: to }).where(eq(messageRef.chatId, from));
                    yield* db.update(telegramPoll).set({ chatId: to }).where(eq(telegramPoll.chatId, from));
                    yield* db.execute(sql`
                delete from comms.poll_forward stale
                using comms.poll_forward other
                where stale.poll_id = other.poll_id
                  and ((stale.chat_id = ${from} and other.chat_id = ${to} and stale.claimed_at <= other.claimed_at)
                    or (stale.chat_id = ${to} and other.chat_id = ${from} and stale.claimed_at < other.claimed_at))`);

                    yield* db.update(gamePost).set({ chatId: to }).where(eq(gamePost.chatId, from));
                    yield* db.update(pollForward).set({ chatId: to }).where(eq(pollForward.chatId, from));
                    yield* db.execute(sql`
                delete from play.lineup_delivery stale
                using play.lineup_delivery other
                where stale.session_id = other.session_id
                  and ((stale.chat_id = ${from} and other.chat_id = ${to} and stale.updated_at <= other.updated_at)
                    or (stale.chat_id = ${to} and other.chat_id = ${from} and stale.updated_at < other.updated_at))`);

                    return yield* db.update(lineupDelivery).set({ chatId: to }).where(eq(lineupDelivery.chatId, from));
                })
            );
        });

        return { profile, groupLocaleOf, findLinkedChat, linkedChatsOf, postingChatsOf, mainGroupOf, moveChat };
    })
}) {
    static readonly layer = Layer.effect(CommunityService, CommunityService.make);
}

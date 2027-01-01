import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type CommunitySettingsSchema, ChatPurposeEnum } from '@rondo/contracts';
import { instantToLocalDate } from '@rondo/core';
import { DbService, telegramChat, community, messageRef, lineupEntry, teamMember, telegramPoll, session, AssignedByEnum } from '@rondo/db';
import { eq, and, notInArray, asc, sql, or, exists, gt } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { postIdIn } from '../../plan/util/post-id-in.util.ts';
import { LiveCommunityError } from '../error/live-community.error.ts';
import { UnknownChatError } from '../error/unknown-chat.error.ts';

import type { ChatContentInterface } from '../../export/interface/chat-content.interface.ts';

const StoredChatsSchema = Schema.Struct({ rows: Schema.Array(Schema.Struct({ chat_id: Schema.FiniteFromString })) });

const pollIdOf = (snapshot: ChatContentInterface['snapshot'], messageId: number): string =>
    snapshot.pipe(
        Option.flatMapNullishOr(({ pollIdByMessage }) => pollIdByMessage.get(messageId)),
        Option.getOrElse(() => `message ${messageId}`)
    );

// A bot is the author or the origin of its poll in some chat, also when the game and its stored poll are gone
const botPollsIn = (chats: readonly ChatContentInterface[]): string[] => {
    const bots = new Set(
        chats.flatMap(({ snapshot }) =>
            Option.match(snapshot, {
                onNone: () => [],
                onSome: ({ users }) => [...users.values()].filter(({ bot }) => bot).map(({ id }) => id)
            })
        )
    );

    return chats.flatMap(({ messages, snapshot }) =>
        messages
            .filter(({ poll, authorId, forwardedFromId }) => isDefined(poll) && (bots.has(authorId ?? 0) || bots.has(forwardedFromId ?? 0)))
            .map(({ id }) => pollIdOf(snapshot, id))
    );
};

export class LiveChatService extends Context.Service<LiveChatService>()('@rondo/ingest-telegram/LiveChatService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const mainChatId = Effect.fn('LiveChatService.mainChatId')(function* ({
            slug,
            otherChats = []
        }: typeof CommunitySettingsSchema.fields.ingest.schema.Type) {
            const others = otherChats.map(({ chatId }) => BigInt(chatId));
            const [row] = yield* db
                .select({ chatId: telegramChat.chatId })
                .from(telegramChat)
                .innerJoin(community, eq(community.id, telegramChat.communityId))
                .where(
                    and(eq(community.slug, slug), eq(telegramChat.purpose, ChatPurposeEnum.MAIN), notInArray(telegramChat.chatId, others))
                )
                .orderBy(asc(telegramChat.createdAt), asc(telegramChat.chatId))
                .limit(1);

            return Option.fromNullishOr(row).pipe(Option.map(({ chatId }) => Number(chatId)));
        });

        const assertBeforeLive = Effect.fn('LiveChatService.assertBeforeLive')(function* (
            { slug, timeZone }: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
            dates: readonly string[],
            isAcknowledged: boolean
        ) {
            const [row] = yield* db.select({ liveSince: community.liveSince }).from(community).where(eq(community.slug, slug));

            const since = isDefined(row?.liveSince) ? instantToLocalDate(row.liveSince, timeZone) : null;
            const late = isDefined(since) ? dates.filter(date => date > since) : [];

            return yield* isDefined(since) && (!isAcknowledged || isNotEmptyArray(late))
                ? LiveCommunityError.make({ since, dates: isAcknowledged ? late : [] })
                : Effect.void;
        });

        const assertKnownChats = Effect.fn('LiveChatService.assertKnownChats')(function* (
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
        ) {
            const { slug, otherChats = [] } = config;
            const mainId = yield* mainChatId(config);
            const result = yield* db.execute(sql`
        with home as (select id from org.community where slug = ${slug})
        select distinct stored.chat_id::text as chat_id from (
            select chat_id from ingest.source_ref where community_id in (select id from home)
            union all select chat_id from comms.imported_poll where community_id in (select id from home)
            union all select entry.chat_id from play.lineup_entry entry
                join scheduling.session game on game.id = entry.session_id where game.community_id in (select id from home)
        ) stored
        where stored.chat_id is not null
    `);
            const { rows } = yield* Schema.decodeUnknownEffect(StoredChatsSchema)(result);
            const known = new Set([...Option.toArray(mainId), ...otherChats.map(({ chatId }) => chatId)]);
            const chatIds = rows.map(row => row.chat_id).filter(chatId => !known.has(chatId));

            return yield* isNotEmptyArray(chatIds) ? UnknownChatError.make({ chatIds }) : Effect.void;
        });

        const liveMessages = Effect.fn('LiveChatService.liveMessages')(function* (
            { slug, otherChats }: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
            mainId: Option.Option<number>
        ) {
            const rows = yield* db
                .select({
                    chatId: sql<number>`${messageRef.chatId}`.mapWith(Number),
                    messageId: messageRef.messageId,
                    isLineup: sql<boolean>`${messageRef.purpose} = 'lineup'`,
                    isStored: sql<boolean>`${or(
                        exists(
                            db
                                .select()
                                .from(lineupEntry)
                                .where(
                                    and(
                                        eq(lineupEntry.sessionId, messageRef.entityId),
                                        gt(lineupEntry.teamOrdinal, 0),
                                        eq(lineupEntry.messageId, messageRef.messageId),
                                        sql`coalesce(${lineupEntry.chatId}, ${Option.getOrNull(mainId)}::bigint) = ${messageRef.chatId}`
                                    )
                                )
                        ),
                        exists(
                            db
                                .select()
                                .from(teamMember)
                                .where(
                                    and(eq(teamMember.sessionId, messageRef.entityId), eq(teamMember.assignedBy, AssignedByEnum.BALANCER))
                                )
                        )
                    )}`,
                    sessionId: messageRef.entityId
                })
                .from(messageRef)
                .innerJoin(telegramChat, eq(telegramChat.chatId, messageRef.chatId))
                .innerJoin(community, eq(community.id, telegramChat.communityId))
                .where(and(eq(community.slug, slug), eq(messageRef.entityType, 'session')));

            return rows.map(({ chatId, messageId, ...row }) =>
                Object.assign(row, {
                    postId: postIdIn({ mainChatId: mainId, otherChats }, { chatId, messageId }),
                    isOtherChat: (otherChats ?? []).some(chat => chat.chatId === chatId)
                })
            );
        });

        const storedBotPolls = Effect.fn('LiveChatService.storedBotPolls')(function* (communitySlug: string) {
            const rows = yield* db
                .select({ pollId: telegramPoll.pollId })
                .from(telegramPoll)
                .innerJoin(session, eq(session.id, telegramPoll.sessionId))
                .innerJoin(community, eq(community.id, session.communityId))
                .where(eq(community.slug, communitySlug));

            return rows.map(({ pollId }) => pollId);
        });

        // Leaves out posts the bot handled live and every copy of a bot's poll
        const withoutBotPosts = Effect.fn('LiveChatService.withoutBotPosts')(function* (
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
            chats: readonly ChatContentInterface[]
        ) {
            const mainId = yield* mainChatId(config);
            const live = yield* liveMessages(config, mainId);
            const botPolls = new Set([...(yield* storedBotPolls(config.slug)), ...botPollsIn(chats)]);
            const handled = new Set(
                live.filter(({ isLineup, isStored }) => !isLineup || isStored).flatMap(({ postId }) => Option.toArray(postId))
            );

            return chats.map(({ messages, snapshot }): ChatContentInterface => ({
                messages: messages.filter(({ id }) => !handled.has(id) && !botPolls.has(pollIdOf(snapshot, id))),
                snapshot
            }));
        });

        return { mainChatId, assertBeforeLive, assertKnownChats, liveMessages, withoutBotPosts };
    })
}) {
    static readonly layer = Layer.effect(LiveChatService, LiveChatService.make);
}

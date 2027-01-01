import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type CommunityIdType, type PersonIdType, ChatPurposeEnum } from '@rondo/contracts';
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
    sourceRef,
    ChatKindEnum
} from '@rondo/db';
import { and, eq, ne, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { ProposalService } from '../../action/service/proposal.service.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';

interface ChatOf {
    readonly communityId: CommunityIdType;
    readonly chatId: bigint;
    readonly actorPersonId: PersonIdType | null;
}

interface Link extends ChatOf {
    readonly title: string;
    readonly type: string;
    readonly topicId?: number | null;
}

const isChatKind = Schema.is(Schema.Enum(ChatKindEnum));

export class GroupService extends Context.Service<GroupService>()('@rondo/core/GroupService', {
    make: Effect.gen(function* () {
        const proposals = yield* ProposalService;
        const auditService = yield* AuditService;
        const db = yield* DbService;
        const groupSettingsService = yield* GroupSettingsService;

        const audited = Effect.fn('GroupService.audited')(function* (
            { communityId, chatId, actorPersonId }: ChatOf,
            action: string,
            diff: unknown = null
        ) {
            return yield* auditService.record({
                communityId,
                actorPersonId,
                action,
                entityType: 'telegram_chat',
                entityId: String(chatId),
                diff
            });
        });

        const link = Effect.fn('GroupService.link')(function* (input: Link) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const { communityId, chatId } = input;
                    const known = yield* groupSettingsService.findKnownChat(Number(chatId)).pipe(
                        Effect.flatMap(found => Effect.fromOption(found.pipe(Option.filter(entry => entry.communityId === communityId)))),
                        Effect.catchTag('NoSuchElementError', () => ActionFailedError.make({ failure: { code: 'chat_not_linked' } }))
                    );

                    const { purpose } = known.chat;
                    const { title } = input;

                    const kind = isChatKind(input.type) ? input.type : ChatKindEnum.SUPERGROUP;
                    const topicId = Predicate.isUndefined(input.topicId) ? (known.chat.topicId ?? null) : input.topicId;

                    if (purpose === ChatPurposeEnum.MAIN) {
                        yield* db
                            .update(telegramChat)
                            .set({ purpose: ChatPurposeEnum.OTHER })
                            .where(
                                and(
                                    eq(telegramChat.communityId, communityId),
                                    eq(telegramChat.purpose, ChatPurposeEnum.MAIN),
                                    ne(telegramChat.chatId, chatId)
                                )
                            );
                        yield* db
                            .update(community)
                            .set({ liveSince: sql`coalesce(${community.liveSince}, now())` })
                            .where(eq(community.id, communityId));
                    }

                    const linked = yield* db
                        .insert(telegramChat)
                        .values({ chatId, communityId, kind, purpose, title, topicId })
                        .onConflictDoUpdate({
                            target: telegramChat.chatId,
                            set: { kind, purpose, title, ...(Predicate.isUndefined(input.topicId) ? {} : { topicId }) },
                            setWhere: eq(telegramChat.communityId, communityId)
                        })
                        .returning({ chatId: telegramChat.chatId });

                    if (!isNotEmptyArray(linked)) {
                        return yield* ActionFailedError.make({ failure: { code: 'chat_not_linked' } });
                    }

                    return yield* audited(input, 'chat.link', { purpose, topicId });
                })
            );
        });

        const unlink = Effect.fn('GroupService.unlink')(function* (input: ChatOf) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    yield* db
                        .delete(telegramChat)
                        .where(and(eq(telegramChat.chatId, input.chatId), eq(telegramChat.communityId, input.communityId)));
                    yield* audited(input, 'chat.unlink');
                })
            );
        });

        const setSwitch = Effect.fn('GroupService.setSwitch')(function* (
            input: ChatOf,
            change: { readonly isPosting: boolean } | { readonly isMentioning: boolean }
        ) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const [changed] = yield* db
                        .update(telegramChat)
                        .set('isPosting' in change && !change.isPosting ? { ...change, isMentioning: false } : change)
                        .where(and(eq(telegramChat.chatId, input.chatId), eq(telegramChat.communityId, input.communityId)))
                        .returning({ title: telegramChat.title });

                    if (!isDefined(changed)) {
                        return yield* ActionFailedError.make({ failure: { code: 'chat_not_linked' } });
                    }

                    if ('isPosting' in change && change.isPosting) {
                        yield* proposals.dropProposals(input.communityId, input.chatId);
                    }

                    yield* audited(input, 'chat.switch', change);

                    return changed;
                })
            );
        });

        const moveImportedChat = Effect.fn('GroupService.moveImportedChat')(function* (from: number, to: number) {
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

        const move = Effect.fn('GroupService.move')(function* (from: bigint, to: bigint) {
            yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [taken] = yield* db.select({ chatId: telegramChat.chatId }).from(telegramChat).where(eq(telegramChat.chatId, to));

                    yield* isDefined(taken)
                        ? db.delete(telegramChat).where(eq(telegramChat.chatId, from))
                        : db.update(telegramChat).set({ chatId: to, kind: ChatKindEnum.SUPERGROUP }).where(eq(telegramChat.chatId, from));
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

        return { link, unlink, setSwitch, move };
    })
}) {
    static readonly layer = Layer.effect(GroupService, GroupService.make);
}

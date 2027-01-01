import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { DbService, gamePost, telegramChat, telegramPoll } from '@rondo/db';
import { TelegramService, type CallOptionsInterface } from '@rondo/telegram';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { topicOptions } from '../../@generic/util/topic-options.util.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';

import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { ChatButtonType } from '../../@generic/type/chat-button.type.ts';
import type { PollTextInterface } from '../interface/poll-text.interface.ts';
import type { ApprovalType } from '../type/approval.type.ts';
import type { SessionIdType } from '@rondo/contracts';

type ChatContent =
    | { readonly _tag: 'text'; readonly link?: ChatButtonType; readonly html: string; readonly hasLinkPreview: boolean }
    | { readonly _tag: 'edit'; readonly link?: ChatButtonType; readonly messageId: number; readonly html: string }
    | { readonly _tag: 'poll'; readonly poll: PollTextInterface; readonly sessionId: SessionIdType }
    | { readonly _tag: 'forward'; readonly fromChatId: bigint; readonly messageId: number; readonly sessionId: SessionIdType }
    | {
          readonly _tag: 'game_post';
          readonly html: string;
          readonly keyboard: readonly (readonly ChatButtonType[])[];
          readonly messageId: number | null;
      }
    | { readonly _tag: 'pin'; readonly messageId: number }
    | { readonly _tag: 'stop_poll'; readonly messageId: number };

interface ChatWrite {
    readonly target: GroupTargetInterface;
    readonly approval: ApprovalType | null;
    readonly content: ChatContent;
    readonly options?: Pick<CallOptionsInterface, 'maxWaitSeconds'>;
}

const refused = (code: 'group_off' | 'not_approved' | 'preview_changed' | 'time_passed') => ActionFailedError.make({ failure: { code } });

const sent = (messageId: number, pollId = '', voters: number | null = null) => ({ messageId, pollId, voters });

export class ChatService extends Context.Service<ChatService>()('@rondo/core/ChatService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const pollPostService = yield* PollPostService;
        const groupSettingsService = yield* GroupSettingsService;
        const sessionService = yield* SessionService;

        const isOwnPost = Effect.fn('ChatService.isOwnPost')(function* (chatId: bigint, sessionId: SessionIdType, messageId: number) {
            const [post] = yield* db
                .select({ sessionId: gamePost.sessionId })
                .from(gamePost)
                .where(and(eq(gamePost.sessionId, sessionId), eq(gamePost.chatId, chatId), eq(gamePost.messageId, messageId)));

            return isDefined(post);
        });

        const isAllowed = (chat: typeof telegramChat.$inferSelect, approval: ApprovalType, content: ChatContent) => {
            switch (approval._tag) {
                case 'approver': {
                    return groupSettingsService.isApproverOf(approval.tgUserId, chat.communityId);
                }
                case 'mention': {
                    return Effect.succeed(chat.isMentioning && content._tag === 'text');
                }
                case 'game_post': {
                    return content._tag === 'game_post' && isDefined(content.messageId)
                        ? isOwnPost(chat.chatId, approval.sessionId, content.messageId)
                        : Effect.succeed(false);
                }
                default: {
                    return approval satisfies never;
                }
            }
        };

        // Closing a poll closes its forwarded copies too, so it writes to every group that has one
        const closureOfMessage = Effect.fn('ChatService.closureOfMessage')(function* (chatId: bigint, messageId: number) {
            const [poll] = yield* db
                .select({ pollId: telegramPoll.pollId, sessionId: telegramPoll.sessionId })
                .from(telegramPoll)
                .where(and(eq(telegramPoll.chatId, chatId), eq(telegramPoll.messageId, messageId)));

            return isDefined(poll) ? { pollId: poll.pollId, chatIds: yield* pollPostService.chatsOf(poll.sessionId) } : null;
        });

        const requireChat = Effect.fn('ChatService.requireChat')(function* (
            chat: typeof telegramChat.$inferSelect | undefined,
            { target, approval, content }: ChatWrite
        ) {
            // Closing a poll is all that a ✅ of its own may do in a group that is switched off
            const isOwnClosure = content._tag === 'stop_poll' && approval?._tag === 'approver' && approval.isClosure === true;

            if (!isDefined(chat) || !(chat.isPosting || isOwnClosure)) {
                return yield* refused('group_off');
            }

            if (!isDefined(approval) || !(yield* isAllowed(chat, approval, content))) {
                return yield* refused('not_approved');
            }

            const isNewMessage =
                ['text', 'poll', 'forward'].includes(content._tag) || (content._tag === 'game_post' && !isDefined(content.messageId));

            return chat.topicId !== target.topicId && isNewMessage ? yield* refused('preview_changed') : chat;
        });

        const requirePass = Effect.fn('ChatService.requirePass')(function* (request: ChatWrite) {
            const { target, approval, content } = request;
            const now = yield* DateTime.nowAsDate;
            const terms = approval?._tag === 'approver' ? approval : null;
            const closure = content._tag === 'stop_poll' ? yield* closureOfMessage(target.chatId, content.messageId) : null;
            const chatIds = [target.chatId, ...(closure?.chatIds ?? [])].filter(chatId => chatId <= 0n);

            for (const chatId of chatIds) {
                const [chat] = yield* db.select().from(telegramChat).where(eq(telegramChat.chatId, chatId));
                yield* requireChat(chat, request);
                const isShown =
                    !isDefined(closure) || (terms?.closes?.pollIds.includes(closure.pollId) && terms.closes.chatIds.includes(`${chatId}`));

                if (isShown !== true) {
                    return yield* refused('preview_changed');
                }
            }

            if (isEmptyArray(chatIds)) {
                return now;
            }

            if (isDefined(terms?.expiresAt) && terms.expiresAt < now) {
                return yield* refused('not_approved');
            }

            const game = 'sessionId' in content ? yield* sessionService.get(content.sessionId) : Option.none();

            return Option.exists(game, ({ startsAt }) => startsAt <= now) ? yield* refused('time_passed') : now;
        });

        // The only place that writes to a chat. A group gets nothing unless it is linked, switched on and the content approved
        const write = Effect.fn('ChatService.write')(function* (request: ChatWrite) {
            // handleUpdate replaces the client per update to track sends and prevent duplicate posts on replay after a failure
            const telegram = yield* TelegramService;
            const { target, content } = request;
            const options = { ...request.options, guard: requirePass(request) };
            const chatId = Number(target.chatId);

            yield* requirePass(request);

            const link = 'link' in content && isDefined(content.link) ? { reply_markup: { inline_keyboard: [[content.link]] } } : {};
            switch (content._tag) {
                case 'text': {
                    const preview = content.hasLinkPreview ? {} : { link_preview_options: { is_disabled: true } };
                    const message = yield* telegram.call(
                        'sendMessage',
                        api => api.sendMessage(chatId, content.html, { parse_mode: 'HTML', ...preview, ...link, ...topicOptions(target) }),
                        options
                    );

                    return sent(message.message_id);
                }
                case 'edit': {
                    yield* telegram.call(
                        'editMessageText',
                        api =>
                            api.editMessageText(chatId, content.messageId, content.html, {
                                parse_mode: 'HTML',
                                ...link,
                                link_preview_options: { is_disabled: true }
                            }),
                        options
                    );

                    return sent(content.messageId);
                }
                case 'game_post': {
                    const { messageId } = content;
                    const markup = { reply_markup: { inline_keyboard: content.keyboard.map(row => [...row]) } };

                    if (isDefined(messageId)) {
                        yield* telegram.call(
                            'editMessageText',
                            api => api.editMessageText(chatId, messageId, { html: content.html }, markup),
                            options
                        );

                        return sent(messageId);
                    }

                    const message = yield* telegram.call(
                        'sendRichMessage',
                        api => api.sendRichMessage(chatId, { html: content.html }, { ...markup, ...topicOptions(target) }),
                        options
                    );

                    return sent(message.message_id);
                }
                case 'poll': {
                    const { question, answers, description, route } = content.poll;
                    const message = yield* telegram.call(
                        'sendPoll',
                        api =>
                            api.sendPoll(
                                chatId,
                                question,
                                answers.map(answer => ({ text: answer })),
                                {
                                    is_anonymous: false,
                                    allows_multiple_answers: false,
                                    ...(isDefined(description) ? { description, description_parse_mode: 'HTML' } : {}),
                                    ...(isDefined(route)
                                        ? { reply_markup: { inline_keyboard: [[{ text: route.label, url: route.url }]] } }
                                        : {}),
                                    ...topicOptions(target)
                                }
                            ),
                        options
                    );

                    return sent(message.message_id, message.poll.id);
                }
                case 'forward': {
                    const message = yield* telegram.call(
                        'forwardMessage',
                        api => api.forwardMessage(chatId, Number(content.fromChatId), content.messageId, topicOptions(target)),
                        options
                    );

                    return sent(message.message_id);
                }
                case 'pin': {
                    yield* telegram.call('pinChatMessage', api =>
                        api.pinChatMessage(chatId, content.messageId, { disable_notification: true })
                    );

                    return sent(content.messageId);
                }
                case 'stop_poll': {
                    const poll = yield* telegram.call('stopPoll', api => api.stopPoll(chatId, content.messageId), options);

                    return sent(content.messageId, poll.id, Predicate.isNumber(poll.total_voter_count) ? poll.total_voter_count : null);
                }
                default: {
                    return content satisfies never;
                }
            }
        });

        return { write };
    })
}) {
    static readonly layer = Layer.effect(ChatService, ChatService.make);
}

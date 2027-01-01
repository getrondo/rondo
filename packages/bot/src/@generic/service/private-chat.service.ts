import { isDefined } from '@rnw-community/shared';
import { AccessService, CommunityService, fitHtml, instantToLocalDate, localTimeOf, text } from '@rondo/core';
import { DbService, adminState, session } from '@rondo/db';
import { TelegramService, type UserType } from '@rondo/telegram';
import { eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { actionCallback } from '../util/action-callback.util.ts';
import { menuText } from '../util/menu-text.util.ts';
import { proposalText } from '../util/proposal-text.util.ts';

import type { MenuUserInterface } from '../interface/menu-user.interface.ts';
import type { ScreenInterface } from '../interface/screen.interface.ts';
import type { ActionIdType, LocaleEnum, SessionIdType } from '@rondo/contracts';
import type { Api } from 'grammy';

type SendOptions = NonNullable<Parameters<Api['sendMessage']>[2]>;

type EditOptions = NonNullable<Parameters<Api['editMessageText']>[3]>;

// Screens and answers go to one person only. A group is written to through ChatService.write, with an approval
const onlyPrivate = (chatId: number) => (chatId > 0 ? Effect.void : Effect.die(new Error('not a private chat')));

const sendPrivate = Effect.fn('PrivateChatService.sendPrivate')(function* (chatId: number, body: string, options: SendOptions = {}) {
    const telegram = yield* TelegramService;
    yield* onlyPrivate(chatId);

    return yield* telegram.call('sendMessage', api => api.sendMessage(chatId, body, options));
});

const editPrivate = Effect.fn('PrivateChatService.editPrivate')(function* ({
    chatId,
    messageId,
    body,
    options = {}
}: {
    readonly chatId: number;
    readonly messageId: number;
    readonly body: string;
    readonly options?: EditOptions;
}) {
    const telegram = yield* TelegramService;
    yield* onlyPrivate(chatId);

    return yield* telegram.call('editMessageText', api => api.editMessageText(chatId, messageId, body, options));
});

const clearPrivateKeyboard = Effect.fn('PrivateChatService.clearPrivateKeyboard')(function* (chatId: number, messageId: number) {
    const telegram = yield* TelegramService;
    yield* onlyPrivate(chatId);

    return yield* telegram.call('editMessageReplyMarkup', api =>
        api.editMessageReplyMarkup(chatId, messageId, { reply_markup: { inline_keyboard: [] } })
    );
});

const confirmationKeyboard = (locale: LocaleEnum, actionId: ActionIdType) => ({
    inline_keyboard: [
        [
            { text: text(locale, 'confirm'), callback_data: actionCallback.build(actionId, 'y') },
            { text: text(locale, 'reject'), callback_data: actionCallback.build(actionId, 'n') }
        ]
    ]
});

const sendProposal = Effect.fn('PrivateChatService.sendProposal')(function* (
    chatId: number,
    locale: LocaleEnum,
    proposal: { readonly actionId: ActionIdType; readonly summary: string }
) {
    yield* sendPrivate(chatId, proposalText(proposal.summary, text(locale, 'confirmQuestion')), {
        reply_markup: confirmationKeyboard(locale, proposal.actionId)
    });
});

type CardOptions = Pick<SendOptions, 'reply_markup' | 'parse_mode'>;

// A card in the group that only the person who tapped sees. Telegram ties it to the tap, so it needs no approval
const sendCard = Effect.fn('PrivateChatService.sendCard')(function* ({
    chatId,
    queryId,
    body,
    options
}: {
    readonly chatId: number;
    readonly queryId: string;
    readonly body: string;
    readonly options: CardOptions;
}) {
    const telegram = yield* TelegramService;

    return yield* telegram.call('sendMessage', api =>
        api.sendMessage(chatId, body, { ...options, ephemeral_message_parameters: { callback_query_id: queryId } })
    );
});

interface CardRef {
    readonly chatId: number;
    readonly tgUserId: number;
    readonly cardId: number;
}

const editCard = Effect.fn('PrivateChatService.editCard')(function* (card: CardRef, body: string, options: EditOptions) {
    const telegram = yield* TelegramService;

    return yield* telegram.call('editEphemeralMessageText', api =>
        api.editEphemeralMessageText(card.chatId, card.tgUserId, card.cardId, body, options)
    );
});

const closeCard = Effect.fn('PrivateChatService.closeCard')(function* (card: CardRef) {
    const telegram = yield* TelegramService;

    return yield* telegram.call('deleteEphemeralMessage', api => api.deleteEphemeralMessage(card.chatId, card.tgUserId, card.cardId));
});

const notModified = /message is not modified/iu;

const showScreen = Effect.fn('PrivateChatService.showScreen')(function* (
    chatId: number,
    messageId: number | null,
    screen: ScreenInterface
) {
    const body = fitHtml(screen.text);
    const options = {
        parse_mode: 'HTML' as const,
        reply_markup: { inline_keyboard: screen.keyboard },
        link_preview_options: { is_disabled: true }
    };

    if (isDefined(messageId)) {
        const isShown = yield* editPrivate({ chatId, messageId, body, options }).pipe(
            Effect.as(true),
            Effect.catch(error => Effect.succeed(notModified.test(error.description)))
        );

        if (isShown) {
            return messageId;
        }
    }

    const sent = yield* sendPrivate(chatId, body, options);

    return sent.message_id;
});

const clearKeyboard = (chatId: number, messageId: number) => clearPrivateKeyboard(chatId, messageId).pipe(Effect.ignore);

const showRevoked = (user: MenuUserInterface, messageId: number | null) =>
    showScreen(user.chatId, messageId, { text: menuText(user.locale, 'revoked'), keyboard: [] });

export class PrivateChatService extends Context.Service<PrivateChatService>()('@rondo/bot/PrivateChatService', {
    make: Effect.gen(function* () {
        const accessService = yield* AccessService;
        const communityService = yield* CommunityService;
        const db = yield* DbService;
        const menuUserOf = Effect.fn('PrivateChatService.menuUserOf')(function* (
            from: Pick<UserType, 'id'>,
            locale: LocaleEnum,
            {
                requested,
                sessionId,
                dialog = false
            }: {
                readonly requested?: string | null;
                readonly sessionId?: SessionIdType | null;
                readonly dialog?: boolean;
            } = {}
        ) {
            const tgUserId = BigInt(from.id);
            const communities = yield* accessService.communityIdsOf(tgUserId);
            const now = yield* DateTime.nowAsDate;
            let communityId = isDefined(requested) ? communities.find(id => id === requested) : communities[0];
            // Game buttons identify a session, even when the offer came from a second community
            if (isDefined(sessionId) && communities.length > 1) {
                const [game] = yield* db.select({ id: session.communityId }).from(session).where(eq(session.id, sessionId));
                if (isDefined(game) && communities.includes(game.id)) {
                    communityId = game.id;
                }
            }
            if (dialog && communities.length > 1) {
                const [row] = yield* db
                    .select({ id: adminState.communityId, expiresAt: adminState.expiresAt })
                    .from(adminState)
                    .where(eq(adminState.tgUserId, tgUserId));
                if (isDefined(row) && row.expiresAt > now && communities.includes(row.id)) {
                    communityId = row.id;
                }
            }

            if (!isDefined(communityId)) {
                return Option.none<MenuUserInterface>();
            }

            const profile = yield* communityService.profile(communityId);
            const timezone = Option.match(profile, { onNone: () => 'Europe/Vienna', onSome: value => value.timezone });

            return Option.some<MenuUserInterface>({
                tgUserId,
                chatId: from.id,
                ...(communities.length > 1 && Option.isSome(profile) ? { communityName: profile.value.name } : {}),
                communityId,
                locale,
                now,
                today: instantToLocalDate(now, timezone),
                nowTime: localTimeOf(now, timezone),
                timezone
            });
        });

        return {
            menuUserOf,
            sendPrivate,
            editPrivate,
            proposalText,
            sendProposal,
            sendCard,
            editCard,
            closeCard,
            showScreen,
            showRevoked,
            clearKeyboard
        };
    })
}) {
    static readonly layer = Layer.effect(PrivateChatService, PrivateChatService.make);
}

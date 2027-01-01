import { isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { AssistantService } from '@rondo/assistant';
import { CommunityService, TelegramAccountService, displayNameOf, causeCodes } from '@rondo/core';
import { type MessageType, TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { GameDraftService } from '../../game/service/game-draft.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

const showNotUnderstood = Effect.fn('Bot.showNotUnderstood')(function* (user: MenuUserInterface) {
    const { showScreen } = yield* PrivateChatService;
    const { continueNewGame } = yield* GameDraftService;

    yield* showScreen(user.chatId, null, {
        text: menuText(user.locale, 'notUnderstood'),
        keyboard: [
            [
                { text: menuText(user.locale, 'newGame'), callback_data: menuCallback.build('ng') },
                { text: menuText(user.locale, 'games'), callback_data: menuCallback.build('gl') }
            ]
        ]
    });
    yield* continueNewGame(user, null);
});

const telegramMessageLimit = 4000;

export const assistantReply = Effect.fn('Bot.assistantReply')(function* (user: MenuUserInterface, message: MessageType, body: string) {
    const { sendPrivate, sendProposal } = yield* PrivateChatService;

    const assistant = yield* AssistantService;
    const communityService = yield* CommunityService;
    const telegramAccountService = yield* TelegramAccountService;

    const telegram = yield* TelegramService;
    const sender = toTelegramUser(message.from ?? { id: 0, is_bot: false, first_name: '' });
    const send = (reply: string) => sendPrivate(user.chatId, reply.slice(0, telegramMessageLimit));
    const personId = yield* telegramAccountService.upsert(sender);
    yield* telegramAccountService.ensureMembership(user.communityId, personId);
    const profile = yield* communityService.profile(user.communityId);
    yield* telegram.call('sendChatAction', api => api.sendChatAction(user.chatId, 'typing')).pipe(Effect.ignore);

    const reply = yield* assistant
        .run({
            communityId: user.communityId,
            tgUserId: user.tgUserId,
            locale: user.locale,
            userText: body,
            prompt: {
                communityName: Option.match(profile, { onNone: () => 'Rondo', onSome: value => value.name }),
                timezone: user.timezone,
                today: user.today,
                weekday: new Intl.DateTimeFormat('en-GB', { timeZone: user.timezone, weekday: 'long' }).format(user.now),
                locale: user.locale,
                adminName: displayNameOf(sender),
                adminPersonId: personId
            }
        })
        .pipe(
            Effect.tapCause(cause => Effect.logError('assistant_run_failed', causeCodes(cause), { communityId: user.communityId })),
            Effect.catchCause(() => Effect.succeed({ text: '', proposals: [] }))
        );

    if (!isNotEmptyString(reply.text) && !isNotEmptyArray(reply.proposals)) {
        yield* showNotUnderstood(user);

        return;
    }

    if (isNotEmptyString(reply.text)) {
        yield* send(reply.text);
    }

    yield* Effect.all(
        Array.from(reply.proposals, proposal => sendProposal(user.chatId, user.locale, proposal)),
        { concurrency: 1, discard: true }
    );
});

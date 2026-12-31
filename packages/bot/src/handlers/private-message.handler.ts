import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { AssistantService, ConversationService } from '@rondo/assistant';
import { DraftSchema, resolveLocale } from '@rondo/contracts';
import { causeCodes, text, displayNameOf, TelegramAccountService, CommunityService } from '@rondo/core';
import { TelegramApiError, TelegramService, adminCommands, type MessageType } from '@rondo/telegram';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { noFollowUp, type FollowUp } from '../context/follow-up';
import { sendPrivate, sendProposal } from '../context/private-chat';
import { toTelegramUser } from '../context/telegram-user.mapper';
import { DialogService } from '../dialog/service/dialog.service.ts';
import { handleGameInput } from '../menu/game-actions/card-input';
import { gamesScreen } from '../menu/games-list.screen';
import { homeScreen, startScreen } from '../menu/home.screen';
import { menuUserOf } from '../menu/menu-user';
import { handleNewGameInput, openNewGame, showNotUnderstood } from '../menu/new-game/new-game.handler';
import { showScreen } from '../menu/show-screen';

import type { MenuUser } from '../menu/screen.interface';

const telegramMessageLimit = 4000;
const commandPattern = /^\/(\w+)(?:@\w+)?/u;
const decodeDraft = Schema.decodeUnknownOption(DraftSchema.cases.new);

const commandScreen = (user: MenuUser, command: string, firstName: string) => {
    if (command === 'games') {
        return gamesScreen(user);
    }

    return command === 'start' || command === 'help' ? startScreen(user, firstName) : homeScreen(user);
};

const runCommand = Effect.fn('Bot.runCommand')(function* (user: MenuUser, command: string, firstName: string) {
    const conversation = yield* ConversationService;
    const dialogService = yield* DialogService;
    const telegram = yield* TelegramService;

    if (command === 'newgame') {
        yield* openNewGame(user, null);

        return;
    }

    yield* dialogService.clear(user.tgUserId);

    if (command === 'reset') {
        yield* conversation.clear(user.tgUserId);
        yield* sendPrivate(user.chatId, '🧹');

        return;
    }

    const shown = yield* commandScreen(user, command, firstName);
    yield* showScreen(user.chatId, null, shown);
    yield* telegram
        .call('setMyCommands', api => api.setMyCommands([...adminCommands[user.locale]], { scope: { type: 'chat', chat_id: user.chatId } }))
        .pipe(Effect.ignore);
});

const typedInput = Effect.fn('Bot.typedInput')(function* (user: MenuUser, message: MessageType) {
    const dialogService = yield* DialogService;

    const state = yield* dialogService.load(user.tgUserId, user.now);
    const draft = state.pipe(Option.flatMap(row => decodeDraft(row.draft)));

    if (Option.isNone(state) || !isDefined(state.value.awaiting)) {
        return false;
    }

    if (Option.isNone(draft)) {
        return yield* handleGameInput(user, state.value, message.text?.trim() ?? '');
    }

    const location = isDefined(message.location) ? { lat: message.location.latitude, lng: message.location.longitude } : null;

    return yield* handleNewGameInput(user, state.value, draft.value, { text: message.text?.trim() ?? null, location });
});

const assistantReply = Effect.fn('Bot.assistantReply')(function* (user: MenuUser, message: MessageType, body: string) {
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

    for (const proposal of reply.proposals) {
        yield* sendProposal(user.chatId, user.locale, proposal);
    }
});

export const handlePrivateMessage = Effect.fn('Bot.handlePrivateMessage')(function* (message: MessageType) {
    const telegramAccountService = yield* TelegramAccountService;

    const sender = message.from;
    const body = message.text?.trim() ?? '';

    if (!isDefined(sender) || sender.is_bot || (!isNotEmptyString(body) && !isDefined(message.location))) {
        return noFollowUp;
    }

    yield* telegramAccountService.upsert(toTelegramUser(sender));
    const user = yield* menuUserOf(sender);

    if (Option.isNone(user)) {
        yield* sendPrivate(message.chat.id, text(resolveLocale(sender.language_code), 'notAdmin'));

        return noFollowUp;
    }

    const command = commandPattern.exec(body)?.[1];

    if (isDefined(command)) {
        yield* runCommand(user.value, command, sender.first_name);

        return noFollowUp;
    }

    if ((yield* typedInput(user.value, message)) || !isNotEmptyString(body)) {
        return noFollowUp;
    }

    const admin = user.value;
    const followUp: FollowUp = Option.some(
        assistantReply(admin, message, body).pipe(
            Effect.tapCause(cause => {
                const error = Cause.squash(cause);
                return Effect.logError('assistant_reply_failed', causeCodes(cause), {
                    communityId: admin.communityId,
                    ...(Schema.is(TelegramApiError)(error) ? { isUncertain: error.isUncertain } : {})
                });
            }),
            Effect.ignore
        )
    );

    return followUp;
});

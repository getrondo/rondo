import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/contracts';
import { TelegramAccountService, text } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { noFollowUp } from '../../@generic/constant/no-follow-up.constant.ts';
import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { failureText } from '../../@generic/util/failure-text.util.ts';
import { TeamViewService } from '../../team/service/team-view.service.ts';

import { assistantReply } from './assistant-reply.handler.ts';
import { runCommand } from './run-command.handler.ts';
import { typedInput } from './typed-input.handler.ts';

import type { processedUpdate } from '@rondo/db';
import type { MessageType } from '@rondo/telegram';

const commandPattern = /^\/(\w+)(?:@\w+)?/u;

export const handlePrivateMessage = Effect.fn('Bot.handlePrivateMessage')(function* (
    message: MessageType,
    { updateId, guestSessionId }: Pick<typeof processedUpdate.$inferSelect, 'updateId' | 'guestSessionId'>
) {
    const { menuUserOf, sendPrivate } = yield* PrivateChatService;
    const telegramAccountService = yield* TelegramAccountService;
    const { showEditor, offerRebuild } = yield* TeamViewService;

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

    if (isDefined(guestSessionId)) {
        yield* showEditor({ user: user.value, sessionId: guestSessionId, messageId: null, notes: [] }).pipe(
            Effect.catchTag('ActionFailedError', error =>
                Effect.gen(function* () {
                    if (error.failure.code !== 'session_not_found') {
                        return yield* offerRebuild(user.value, null, error);
                    }

                    return yield* sendPrivate(message.chat.id, failureText(user.value.locale, error.failure).text);
                })
            )
        );

        return noFollowUp;
    }

    const command = commandPattern.exec(body)?.[1];

    if (isDefined(command)) {
        yield* runCommand(user.value, command, sender.first_name);

        return noFollowUp;
    }

    if ((yield* typedInput(user.value, message, updateId)) || !isNotEmptyString(body)) {
        return noFollowUp;
    }

    const admin = user.value;
    const followUp = Option.some(
        assistantReply(admin, message, body).pipe(
            Effect.tapCause(cause => Effect.logError('assistant_reply_failed', failureDetails(cause), { communityId: admin.communityId })),
            Effect.ignore
        )
    );

    return followUp;
});

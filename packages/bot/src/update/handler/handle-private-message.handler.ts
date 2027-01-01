import { isDefined, isNotEmptyString, isBoolean } from '@rnw-community/shared';
import { TelegramAccountService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { noFollowUp } from '../../@generic/constant/no-follow-up.constant.ts';
import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { languageScreen } from '../../@generic/screen/language.screen.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { SignupDeliveryService } from '../../notice/service/signup-delivery.service.ts';
import { TeamEntryService } from '../../team/service/team-entry.service.ts';
import { decodeReply } from '../util/decode-reply.util.ts';

import { assistantReply } from './assistant-reply.handler.ts';
import { registerCommands } from './register-commands.handler.ts';
import { runCommand } from './run-command.handler.ts';
import { typedInput } from './typed-input.handler.ts';

import type { processedUpdate } from '@rondo/db';
import type { MessageType } from '@rondo/telegram';

const commandPattern = /^\/(\w+)(?:@\w+)?/u;

export const handlePrivateMessage = Effect.fn('Bot.handlePrivateMessage')(function* (
    message: MessageType,
    claim: typeof processedUpdate.$inferSelect
) {
    const { menuUserOf, showScreen } = yield* PrivateChatService;
    const telegramAccountService = yield* TelegramAccountService;
    const { showTyped } = yield* TeamEntryService;
    const dialogService = yield* DialogService;

    const sender = message.from;
    const body = message.text?.trim() ?? '';

    if (!isDefined(sender) || sender.is_bot || (!isNotEmptyString(body) && !isDefined(message.location))) {
        return noFollowUp;
    }

    yield* telegramAccountService.upsert(toTelegramUser(sender));
    const locale = yield* telegramAccountService.localeOf(BigInt(sender.id), sender.language_code);
    const command = commandPattern.exec(body)?.[1];
    if (command === 'language') {
        yield* dialogService.stopAwaiting(BigInt(sender.id));
        yield* showScreen(message.chat.id, null, languageScreen(locale));
        return noFollowUp;
    }

    const { guestSessionId } = claim;
    const decoded = decodeReply(claim.typedReply);
    if (Option.isNone(decoded)) {
        yield* Effect.logWarning('typed_reply_invalid');
        yield* showScreen(message.chat.id, null, { text: menuText(locale, 'staleScreen'), keyboard: [] });
        return noFollowUp;
    }
    const saved = decoded.value;
    const user = yield* menuUserOf(sender, locale, {
        requested: saved?.communityId ?? null,
        sessionId: guestSessionId,
        dialog: !isDefined(command) && !isDefined(saved) && !isDefined(guestSessionId)
    });

    if (Option.isNone(user)) {
        const { greeting } = yield* SignupDeliveryService;
        const screen = yield* greeting(BigInt(sender.id), locale);
        yield* showScreen(message.chat.id, null, screen);
        if (isDefined(command)) {
            yield* registerCommands(message.chat.id, locale, false);
        }

        return noFollowUp;
    }

    if (isDefined(command)) {
        yield* runCommand(user.value, command, sender.first_name);
        return noFollowUp;
    }

    const admin = user.value;
    const legacy = isDefined(guestSessionId)
        ? ({ _tag: 'teams', sessionId: guestSessionId, outcome: { _tag: 'placed', notes: [] } } as const)
        : null;
    const reply = saved?.reply ?? legacy ?? (yield* typedInput(admin, message, claim));
    if (!isBoolean(reply)) {
        if (reply._tag === 'screen') {
            yield* dialogService.showDialog(admin, reply, isDefined(saved));
        } else {
            yield* showTyped(admin, reply);
        }
        return noFollowUp;
    }

    if (reply || !isNotEmptyString(body)) {
        return noFollowUp;
    }

    const followUp = Option.some(
        assistantReply(admin, message, body).pipe(
            Effect.tapCause(cause => Effect.logError('assistant_reply_failed', failureDetails(cause), { communityId: admin.communityId })),
            Effect.ignore
        )
    );

    return followUp;
});

import { isDefined } from '@rnw-community/shared';
import { EntryIdSchema, resolveLocale, type EntryBodySchema } from '@rondo/contracts';
import {
    addMillis,
    boardLinkOf,
    gameDurationMinutes,
    GameRecordService,
    type GameViewInterface,
    PostDeliveryService,
    CommunityService,
    TelegramAccountService,
    plainText
} from '@rondo/core';
import { type CallbackQueryType, TelegramService } from '@rondo/telegram';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import { v5 as uuidv5 } from 'uuid';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { failureText } from '../../@generic/util/failure-text.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { RecordPostService } from '../service/record-post.service.ts';
import { matchOperation } from '../util/match-operation.util.ts';
import { recordText } from '../util/record-text.util.ts';

import { answerTo } from './answer-to.handler.ts';

import type { AnswerInterface } from '../interface/answer.interface.ts';
import type { RecordCardInterface } from '../interface/record-card.interface.ts';

const notModified = /message is not modified/iu;

// Telegram may deliver one tap twice, and it must stay one entry
const entryIdOf = (queryId: string) => EntryIdSchema.make(uuidv5(queryId, uuidv5.URL));

const writingOps = new Set(['w', 'n', 'y', 'z']);

const showAnswer = Effect.fn('Bot.showRecordCard')(function* (
    query: CallbackQueryType,
    screen: RecordCardInterface | 'close',
    { game, now }: { readonly game: GameViewInterface['game']; readonly now: Date }
) {
    const { closeCard, editCard, sendCard } = yield* PrivateChatService;

    const { message, from } = query;

    if (!isDefined(message)) {
        return;
    }

    const card = { chatId: message.chat.id, tgUserId: from.id, cardId: message.ephemeral_message_id ?? 0 };

    if (screen === 'close') {
        yield* closeCard(card);

        return;
    }

    const end = game.endsAt ?? addMillis(game.startsAt, gameDurationMinutes * 60_000);
    const live = now >= game.startsAt && now < end;
    const url = screen.withBoard === true && live ? yield* boardLinkOf(game.id) : null;
    const { keyboard } = screen;
    const last = keyboard.at(-1);
    const hasClose =
        last?.some(button => 'callback_data' in button && button.callback_data === recordCallback.build(game.id, 'x')) === true;
    const index = hasClose ? keyboard.length - 1 : keyboard.length;
    const rows = isDefined(url)
        ? [...keyboard.slice(0, index), [{ text: recordText(resolveLocale(from.language_code), 'board'), url }], ...keyboard.slice(index)]
        : keyboard;
    const options = { parse_mode: 'HTML' as const, reply_markup: { inline_keyboard: rows } };

    yield* isDefined(message.ephemeral_message_id)
        ? editCard(card, screen.text, options)
        : sendCard({ chatId: message.chat.id, queryId: query.id, body: screen.text, options });
});

const recordTap = Effect.fn('Bot.recordTap')(function* (query: CallbackQueryType) {
    const { refreshPost } = yield* RecordPostService;

    const gameRecordService = yield* GameRecordService;
    const postDeliveryService = yield* PostDeliveryService;
    const communityService = yield* CommunityService;
    const telegramAccountService = yield* TelegramAccountService;

    const locale = resolveLocale(query.from.language_code);
    const parsed = recordCallback.parse(query.data ?? '');
    const chatId = query.message?.chat.id;

    if (!isDefined(parsed) || !isDefined(chatId)) {
        return menuText(locale, 'stale');
    }

    const { sessionId, op, args } = parsed;
    const now = yield* DateTime.nowAsDate;
    const view = yield* gameRecordService.load(sessionId);
    const chat = yield* communityService.findLinkedChat(BigInt(chatId));

    if (!Option.exists(chat, ({ communityId }) => communityId === view.game.communityId)) {
        return menuText(locale, 'stale');
    }

    const tapped = yield* telegramAccountService.personIdOf(BigInt(query.from.id));
    const personId = yield* gameRecordService.requireRecorder(view, tapped);

    if (isDefined(query.message) && !isDefined(query.message.ephemeral_message_id)) {
        yield* postDeliveryService.adopt(sessionId, BigInt(chatId), query.message.message_id);
    }

    const id = entryIdOf(query.id);
    const add = (body: typeof EntryBodySchema.Type, isCurrent?: (current: GameViewInterface) => boolean) =>
        gameRecordService.addEntries({
            sessionId,
            personId,
            now,
            ...(isDefined(isCurrent) ? { isCurrent } : {}),
            entries: [{ id, happenedAt: now, body }]
        });
    const answer: AnswerInterface = yield* answerTo(op, { view, user: { locale, personId }, args, id, add });
    const shown = isDefined(answer.screen)
        ? showAnswer(query, answer.screen, { game: view.game, now }).pipe(
              Effect.catchTag('TelegramApiError', error =>
                  notModified.test(error.description)
                      ? Effect.void
                      : Effect.logWarning('record_card_display_failed', failureDetails(error), { sessionId })
              )
          )
        : Effect.void;
    const writes = matchOperation(op)?.writes ?? writingOps.has(op);
    const refreshed = writes
        ? refreshPost(sessionId).pipe(
              Effect.catchCause(cause => Effect.logError('record_refresh_failed', failureDetails(cause), { sessionId }))
          )
        : Effect.void;
    yield* Effect.all([shown, refreshed], { concurrency: 2, discard: true });

    return answer.toast;
});

export const handleRecordTap = Effect.fn('Bot.handleRecordTap')(function* (query: CallbackQueryType) {
    const telegram = yield* TelegramService;
    const locale = resolveLocale(query.from.language_code);
    const toast = yield* recordTap(query).pipe(
        Effect.catchTag('ActionFailedError', error => Effect.succeed(plainText(failureText(locale, error.failure).text)))
    );
    yield* telegram
        .call('answerCallbackQuery', api => api.answerCallbackQuery(query.id, isDefined(toast) ? { text: toast } : {}))
        .pipe(Effect.ignore);
});

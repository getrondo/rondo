import { isDefined } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/contracts';
import { DecisionService, plainText } from '@rondo/core';
import { type CallbackQueryType, TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { actionCallback } from '../../@generic/util/action-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { parseMenuTap } from '../../@generic/util/parse-menu-tap.util.ts';
import { outcomeText } from '../../approval/screen/outcome-text.screen.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { GameDraftService } from '../../game/service/game-draft.service.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { handleRecordTap } from '../../record/handler/handle-record-tap.handler.ts';

import { handleMenuCallback } from './handle-menu-callback.handler.ts';

export const handleCallbackQuery = Effect.fn('Bot.handleCallbackQuery')(function* (query: CallbackQueryType) {
    const { actionContextFor } = yield* ApprovalService;
    const { noteOutcome, askApprover } = yield* DecisionOutcomeService;

    const { menuUserOf, showScreen, editPrivate } = yield* PrivateChatService;
    const { openNewGameFrom } = yield* GameDraftService;
    const { gameCardPage } = yield* GameListService;
    const decisionService = yield* DecisionService;
    const telegram = yield* TelegramService;
    const match = actionCallback.parse(query.data ?? '');
    const answer = telegram.call('answerCallbackQuery', api => api.answerCallbackQuery(query.id)).pipe(Effect.ignore);

    if (query.data?.startsWith('r:') === true) {
        yield* handleRecordTap(query);

        return;
    }

    const tap = parseMenuTap(query.data ?? '');
    if (isDefined(tap) && query.message?.chat.type === 'private') {
        yield* handleMenuCallback(query, tap, query.message).pipe(
            Effect.tapErrorTag(['EffectDrizzleQueryError', 'SqlError'], () => {
                const text = menuText(resolveLocale(query.from.language_code), 'retryMenu');
                return telegram.call('answerCallbackQuery', api => api.answerCallbackQuery(query.id, { text })).pipe(Effect.ignore);
            })
        );

        return;
    }

    if (!isDefined(match) || query.message?.chat.type !== 'private') {
        yield* answer;

        return;
    }

    const tgUserId = BigInt(query.from.id);
    const locale = resolveLocale(query.from.language_code);
    yield* answer;
    const { actionId, answer: choice } = match;
    const isEdited = choice === 'e';
    const outcome = yield* decisionService.decide({
        actionId,
        tgUserId,
        confirm: choice === 'y',
        context: actionContextFor
    });
    const { message } = query;
    const asked =
        outcome._tag === 'awaiting'
            ? yield* askApprover(outcome.request, locale, outcome.request.approver.tgUserId === tgUserId)
            : { text: '', rows: [] };
    const shown = outcome._tag === 'awaiting' ? `${outcome.request.summary}\n\n${plainText(asked.text)}` : outcomeText(locale, outcome);
    yield* noteOutcome(outcome, { actionId, decidedBy: tgUserId, isEdited });

    // A second tap leaves the message to the first one
    if (isDefined(message) && outcome._tag !== 'missing') {
        yield* editPrivate({
            chatId: message.chat.id,
            messageId: message.message_id,
            body: shown,
            options: { reply_markup: { inline_keyboard: asked.rows } }
        }).pipe(Effect.ignore);
    }

    if (isEdited && outcome._tag === 'rejected') {
        const { action } = outcome;
        const user = yield* menuUserOf(query.from);

        if (Option.isNone(user) || !isDefined(action)) {
            return;
        }

        if (action._tag === 'create_session') {
            yield* openNewGameFrom(user.value, action);
        } else if ('sessionId' in action && isDefined(action.sessionId)) {
            const card = yield* gameCardPage(user.value, action.sessionId, { header: null });
            yield* showScreen(user.value.chatId, null, card);
        }
    }
});

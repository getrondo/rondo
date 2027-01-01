import { isDefined } from '@rnw-community/shared';
import { type LocaleEnum, resolveLocale } from '@rondo/contracts';
import { blocked, DecisionService, TelegramAccountService, plainText } from '@rondo/core';
import { type CallbackQueryType, TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { actionCallback } from '../../@generic/util/action-callback.util.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { parseMenuTap } from '../../@generic/util/parse-menu-tap.util.ts';
import { signupCallback } from '../../@generic/util/signup-callback.util.ts';
import { outcomeText } from '../../approval/screen/outcome-text.screen.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { GameDraftService } from '../../game/service/game-draft.service.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { handleRecordTap } from '../../record/handler/handle-record-tap.handler.ts';

import { handleMenuCallback } from './handle-menu-callback.handler.ts';
import { handleSignupTap } from './handle-signup-tap.handler.ts';

const handleTap = Effect.fn('Bot.handleTap')(function* (query: CallbackQueryType, locale: LocaleEnum) {
    const { actionContextFor } = yield* ApprovalService;
    const { noteOutcome, askApprover } = yield* DecisionOutcomeService;

    const { menuUserOf, showScreen, editPrivate } = yield* PrivateChatService;
    const { openNewGameFrom } = yield* GameDraftService;
    const { gameCardPage } = yield* GameListService;
    const decisionService = yield* DecisionService;
    const telegram = yield* TelegramService;
    const accounts = yield* TelegramAccountService;
    const tgUserId = BigInt(query.from.id);
    yield* accounts
        .rememberLanguage(tgUserId, query.from.language_code)
        .pipe(Effect.catch(error => Effect.logWarning('remember_language_failed', failureDetails(error))));
    const match = actionCallback.parse(query.data ?? '');
    const answer = telegram.call('answerCallbackQuery', api => api.answerCallbackQuery(query.id)).pipe(Effect.ignore);

    if (query.data?.startsWith('r:') === true) {
        yield* handleRecordTap(query, locale);
        return;
    }

    const signup = signupCallback.parse(query.data ?? '');
    if (isDefined(signup) && query.message?.chat.type === 'private' && query.message.chat.id === query.from.id) {
        yield* handleSignupTap(signup, locale, { chatId: query.from.id, messageId: query.message.message_id, queryId: query.id });
        return;
    }

    const tap = parseMenuTap(query.data ?? '');
    if (isDefined(tap) && query.message?.chat.type === 'private') {
        yield* handleMenuCallback(query, tap, { message: query.message, locale });
        return;
    }

    if (!isDefined(match) || query.message?.chat.type !== 'private') {
        yield* answer;
        return;
    }
    const { actionId, answer: choice } = match;
    const isEdited = choice === 'e';
    const outcome = yield* decisionService.decide({
        actionId,
        tgUserId,
        locale,
        confirm: choice === 'y',
        context: actionContextFor
    });
    yield* answer;
    const { message } = query;
    const asked =
        outcome._tag === 'awaiting'
            ? yield* askApprover(outcome.request, locale, outcome.request.approver.tgUserId === tgUserId)
            : { text: '', rows: [] };
    yield* noteOutcome(outcome, { actionId, decidedBy: tgUserId, isEdited });

    // A second tap leaves the message to the first one
    if (outcome._tag !== 'missing') {
        yield* editPrivate({
            chatId: message.chat.id,
            messageId: message.message_id,
            body: outcomeText(locale, outcome, plainText(asked.text)),
            options: { reply_markup: { inline_keyboard: asked.rows } }
        }).pipe(Effect.ignore);
    }

    if (isEdited && outcome._tag === 'rejected' && isDefined(outcome.action)) {
        const { action } = outcome;
        const user = yield* menuUserOf(query.from, locale);

        if (Option.isSome(user)) {
            if (action._tag === 'create_session') {
                yield* openNewGameFrom(user.value, action);
            } else if ('sessionId' in action && isDefined(action.sessionId)) {
                const card = yield* gameCardPage(user.value, action.sessionId, { header: null });
                yield* showScreen(user.value.chatId, null, card);
            }
        }
    }
});

// Once the user has retry advice, a redelivery must not run the tap later
export const handleCallbackQuery = Effect.fn('Bot.handleCallbackQuery')(function* (query: CallbackQueryType) {
    const accounts = yield* TelegramAccountService;
    const telegram = yield* TelegramService;
    let locale = resolveLocale(query.from.language_code);
    yield* accounts.localeOf(BigInt(query.from.id), query.from.language_code).pipe(
        Effect.flatMap(chosen => {
            locale = chosen;
            return handleTap(query, chosen);
        }),
        Effect.catchTag(['EffectDrizzleQueryError', 'SqlError'], error => {
            const busy = blocked(error);
            const text = menuText(locale, busy ? 'reasonLockTimeout' : 'retryMenu');
            const answer = telegram.call('answerCallbackQuery', api => api.answerCallbackQuery(query.id, { text })).pipe(Effect.ignore);
            return busy ? answer : answer.pipe(Effect.andThen(Effect.fail(error)));
        })
    );
});

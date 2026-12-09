import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/core/i18n/locale';
import { rememberLanguage, upsertTelegramUser } from '@rondo/core/identity/telegram-user';
import { hasCard, hasSepa, noPayee, payeeOf, paymentsEnabled } from '@rondo/core/payments/payee';
import { looksLikePaymentDetails } from '@rondo/core/payments/payee-validation';
import { boardOf, payableGamesOf } from '@rondo/core/payments/payment-board';
import { getSession } from '@rondo/core/sessions/session.service';
import { personNames } from '@rondo/core/teams/team-inputs';
import { Telegram } from '@rondo/telegram/service/telegram.service';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { sendPrivate } from '../../context/private-chat';
import { toTelegramUser } from '../../context/telegram-user.mapper';
import { fromShortId } from '../../utils/from-short-id.util';
import { menuText, type MenuKey } from '../menu-text';
import { showScreen } from '../show-screen';

import { parsePayData, type PayData } from './pay-callback';
import { claim, withdraw } from './pay-claim';
import { sendQr } from './pay-qr';
import { payCardScreen, payGameScreen, payListScreen, paySepaScreen } from './payer.screens';

import type { MenuUser } from '../screen.interface';
import type { PayableLookup, Payer } from './payer.interface';
import type { CallbackQuery, User } from '@rondo/telegram/webhook/telegram-update.model';

type Lookup = ({ readonly _tag: 'found' } & PayableLookup) | { readonly _tag: 'refused'; readonly notice: MenuKey };

const refused = (notice: MenuKey): Lookup => ({ _tag: 'refused', notice });

const payerOf = Effect.fn('Bot.payerOf')(function* (from: User) {
    const personId = yield* upsertTelegramUser(toTelegramUser(from));
    const names = yield* personNames([personId]);
    const now = yield* DateTime.nowAsDate;

    return {
        tgUserId: BigInt(from.id),
        chatId: from.id,
        personId,
        locale: resolveLocale(from.language_code),
        now,
        displayName: names.get(personId) ?? from.first_name
    } satisfies Payer;
});

// Every tap asks again: details go only to someone who has a row on the board of a game that still counts
const lookupGame = Effect.fn('Bot.lookupPayGame')(function* (payer: Payer, shortId: string | null) {
    const sessionId = fromShortId(shortId ?? '');
    const game = isDefined(sessionId) ? yield* getSession(sessionId) : Option.none();

    if (Option.isNone(game) || game.value.status === 'draft') {
        return refused('unknownGame');
    }

    if (game.value.status === 'cancelled' || game.value.status === 'moved') {
        return refused('payGameCancelled');
    }

    if (!(yield* paymentsEnabled(game.value.communityId))) {
        return refused('payNothing');
    }

    const board = yield* boardOf(game.value.id);
    const row = board.rows.find(candidate => candidate.payer.personId === payer.personId);

    if (!isDefined(row)) {
        return refused('payNotPayer');
    }

    const payee = yield* payeeOf(game.value.communityId);

    return { _tag: 'found', game: game.value, row, payee: Option.getOrElse(payee, () => noPayee) } satisfies Lookup;
});

const showLookup = Effect.fn('Bot.showPayLookup')(function* (
    payer: Payer,
    messageId: number | null,
    found: Lookup,
    screenOf: typeof payGameScreen
) {
    if (found._tag === 'refused') {
        return yield* showScreen(payer.chatId, messageId, { text: menuText(payer.locale, found.notice), keyboard: [] });
    }

    return yield* showScreen(payer.chatId, messageId, screenOf(payer, found.game, found.row, found.payee));
});

const openPayGame = Effect.fn('Bot.openPayGame')(function* (payer: Payer, shortId: string | null, messageId: number | null) {
    const found = yield* lookupGame(payer, shortId);
    yield* showLookup(payer, messageId, found, payGameScreen);
});

export const handlePayStart = Effect.fn('Bot.handlePayStart')(function* (from: User, shortId: string) {
    const payer = yield* payerOf(from);
    yield* openPayGame(payer, shortId, null);
});

// True when it answered, so a member without games still hears the usual greeting for /start
export const handlePayCommand = Effect.fn('Bot.handlePayCommand')(function* (from: User, command: string) {
    const payer = yield* payerOf(from);
    const games = yield* payableGamesOf(payer.personId, payer.now);

    if (isNotEmptyArray(games)) {
        yield* showScreen(payer.chatId, null, payListScreen(payer.locale, games));

        return true;
    }

    if (command === 'pay') {
        yield* sendPrivate(payer.chatId, menuText(payer.locale, 'payNothing'));

        return true;
    }

    return false;
});

const payTap = Effect.fn('Bot.payTap')(function* (payer: Payer, data: PayData, messageId: number) {
    if (data.op === 'l') {
        const games = yield* payableGamesOf(payer.personId, payer.now);
        yield* showScreen(payer.chatId, messageId, payListScreen(payer.locale, games));

        return Option.none<string>();
    }

    const found = yield* lookupGame(payer, data.shortId);

    if (found._tag === 'refused' || data.op === 'o') {
        yield* showLookup(payer, messageId, found, payGameScreen);

        return Option.none<string>();
    }

    switch (data.op) {
        case 's': {
            yield* showLookup(payer, messageId, found, hasSepa(found.payee) ? paySepaScreen : payGameScreen);

            return Option.none<string>();
        }
        case 'u': {
            yield* showLookup(payer, messageId, found, hasCard(found.payee) ? payCardScreen : payGameScreen);

            return Option.none<string>();
        }
        case 'q': {
            if (hasSepa(found.payee)) {
                yield* sendQr(payer, messageId, found);
            } else {
                yield* showLookup(payer, messageId, found, payGameScreen);
            }

            return Option.none<string>();
        }
        case 'c': {
            const toast = yield* claim(payer, found, data.arg === 'u' ? 'ua_card' : 'sepa');
            const refreshed = yield* lookupGame(payer, data.shortId);
            yield* showLookup(payer, messageId, refreshed, payGameScreen);

            return toast;
        }
        case 'x': {
            const toast = yield* withdraw(payer, found.game);
            const refreshed = yield* lookupGame(payer, data.shortId);

            if (refreshed._tag === 'refused') {
                const games = yield* payableGamesOf(payer.personId, payer.now);
                yield* showScreen(payer.chatId, messageId, payListScreen(payer.locale, games));

                return toast;
            }

            yield* showLookup(payer, messageId, refreshed, payGameScreen);

            return toast;
        }
        default: {
            return Option.none<string>();
        }
    }
});

export const handlePayTap = Effect.fn('Bot.handlePayTap')(function* (query: CallbackQuery, messageId: number) {
    const telegram = yield* Telegram;
    yield* rememberLanguage(BigInt(query.from.id), query.from.language_code);
    const data = parsePayData(query.data ?? '');
    const payer = yield* payerOf(query.from);
    const toast = isDefined(data) ? yield* payTap(payer, data, messageId) : Option.none<string>();

    yield* telegram
        .call('answerCallbackQuery', api => api.answerCallbackQuery(query.id, Option.isSome(toast) ? { text: toast.value } : {}))
        .pipe(Effect.ignore);
});

// Typed into the chat it would go to the assistant, with its stored history
export const keepDetailsOut = Effect.fn('Bot.keepDetailsOut')(function* (user: MenuUser, body: string) {
    if (!looksLikePaymentDetails(body)) {
        return false;
    }

    yield* sendPrivate(user.chatId, menuText(user.locale, 'payeeNotHere'));

    return true;
});

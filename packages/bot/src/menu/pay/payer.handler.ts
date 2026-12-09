import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/core/i18n/locale';
import { rememberLanguage, upsertTelegramUser } from '@rondo/core/identity/telegram-user';
import { noPayee, payeeOf, paymentsEnabled } from '@rondo/core/payments/payee';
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
import { toShortId } from '../../utils/to-short-id.util';
import { menuText, type MenuKey } from '../menu-text';
import { showScreen } from '../show-screen';

import { parsePayData, type PayData } from './pay-callback';
import { claim, withdraw } from './pay-claim';
import { payGameScreen, payListScreen } from './payer.screens';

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

// The way back to the list is offered only when there is a list to go back to
const showLookup = Effect.fn('Bot.showPayLookup')(function* (payer: Payer, messageId: number | null, found: Lookup, hasSeveral: boolean) {
    if (found._tag === 'refused') {
        return yield* showScreen(payer.chatId, messageId, { text: menuText(payer.locale, found.notice), keyboard: [] });
    }

    return yield* showScreen(payer.chatId, messageId, payGameScreen(payer, found, hasSeveral));
});

const openPayGame = Effect.fn('Bot.openPayGame')(function* (payer: Payer, shortId: string | null, hasSeveral: boolean) {
    const found = yield* lookupGame(payer, shortId);
    yield* showLookup(payer, null, found, hasSeveral);
});

export const handlePayStart = Effect.fn('Bot.handlePayStart')(function* (from: User, shortId: string) {
    const payer = yield* payerOf(from);
    const games = yield* payableGamesOf(payer.personId, payer.now);
    yield* openPayGame(payer, shortId, games.length > 1);
});

// Only the explicit /pay opens this: a plain /start never shows a payment
export const handlePayCommand = Effect.fn('Bot.handlePayCommand')(function* (from: User) {
    const payer = yield* payerOf(from);
    const games = yield* payableGamesOf(payer.personId, payer.now);
    const [only, ...others] = games.filter(entry => entry.row.payment?.status !== 'confirmed');

    if (isEmptyArray(games)) {
        yield* sendPrivate(payer.chatId, menuText(payer.locale, 'payNothing'));
    } else if (isDefined(only) && isEmptyArray(others)) {
        yield* openPayGame(payer, toShortId(only.game.id), games.length > 1);
    } else {
        yield* showScreen(payer.chatId, null, payListScreen(payer.locale, games));
    }
});

const payTap = Effect.fn('Bot.payTap')(function* (payer: Payer, data: PayData, messageId: number) {
    if (data.op === 'l') {
        const games = yield* payableGamesOf(payer.personId, payer.now);
        yield* showScreen(payer.chatId, messageId, payListScreen(payer.locale, games));

        return Option.none<string>();
    }

    const found = yield* lookupGame(payer, data.shortId);
    const hasSeveral = (yield* payableGamesOf(payer.personId, payer.now)).length > 1;

    if (found._tag === 'refused' || data.op === 'o') {
        yield* showLookup(payer, messageId, found, hasSeveral);

        return Option.none<string>();
    }

    const toast = data.op === 'c' ? yield* claim(payer, found) : yield* withdraw(payer, found.game);
    const refreshed = yield* lookupGame(payer, data.shortId);

    // Taking the claim back may leave the player with nothing on this game, so the list is the next screen
    if (refreshed._tag === 'refused' && data.op === 'x') {
        const games = yield* payableGamesOf(payer.personId, payer.now);
        yield* showScreen(payer.chatId, messageId, payListScreen(payer.locale, games));

        return toast;
    }

    yield* showLookup(payer, messageId, refreshed, hasSeveral);

    return toast;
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

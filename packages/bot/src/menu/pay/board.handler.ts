import { isDefined } from '@rnw-community/shared';
import { personIdOfTelegramUser } from '@rondo/core/identity/telegram-user';
import { clearAdminState } from '@rondo/core/menu/admin-state.repository';
import { clearPayment, confirmPayment, markCash } from '@rondo/core/payments/game-payment';
import { savePayeeField } from '@rondo/core/payments/payee';
import { boardOf, payableGamesOf } from '@rondo/core/payments/payment-board';
import { requireSession } from '@rondo/core/sessions/session.service';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { fromShortId } from '../../utils/from-short-id.util';
import { menuText } from '../menu-text';
import { showScreen } from '../show-screen';

import { boardScreen, paymentsHomeScreen, personScreen } from './board.screens';
import { canEditPayee } from './can-edit-payee';
import { askPayee } from './payee-input';
import { payeeScreen } from './payee.screens';
import { payListScreen } from './payer.screens';

import type { MenuUser } from '../screen.interface';
import type { BoardRow, PayeeChange } from '@rondo/core/payments/payment.model';

const removals: Readonly<Record<string, PayeeChange>> = {
    b: { field: 'bic', value: null },
    c: { field: 'card', value: null }
};

const stale = (user: MenuUser) => Option.some(menuText(user.locale, 'stale'));

const rowOf = Effect.fn('Bot.boardRowOf')(function* (user: MenuUser, sessionId: string, personShortId: string) {
    yield* requireSession(user.communityId, sessionId);
    const personId = fromShortId(personShortId);
    const board = yield* boardOf(sessionId);

    return Option.fromNullishOr(board.rows.find(row => row.payer.personId === personId));
});

const decide = Effect.fn('Bot.decidePayment')(function* (user: MenuUser, op: string, sessionId: string, row: BoardRow) {
    const target = {
        communityId: user.communityId,
        sessionId,
        personId: row.payer.personId,
        actorPersonId: yield* personIdOfTelegramUser(user.tgUserId)
    };

    if (op === 'c') {
        return yield* confirmPayment(target);
    }

    if (op === 'k') {
        yield* markCash(target, row.dueCents);
    } else {
        yield* clearPayment(target);
    }

    return true;
});

const personTap = Effect.fn('Bot.personTap')(function* (user: MenuUser, parts: readonly string[], messageId: number) {
    const [, op = '', id = '', personShortId = '', page = '0'] = parts;
    const sessionId = fromShortId(id);

    if (!isDefined(sessionId)) {
        return stale(user);
    }

    const row = yield* rowOf(user, sessionId, personShortId);

    if (Option.isNone(row)) {
        return stale(user);
    }

    if (op === 'p') {
        const shown = yield* personScreen(user, sessionId, row.value, Number(page) || 0);
        yield* showScreen(user.chatId, messageId, shown);

        return Option.none<string>();
    }

    const isDone = yield* decide(user, op, sessionId, row.value);
    const shown = yield* boardScreen(user, sessionId, Number(page) || 0);
    yield* showScreen(user.chatId, messageId, shown);

    return isDone ? Option.some(menuText(user.locale, 'paySavedToast')) : stale(user);
});

const payeeTap = Effect.fn('Bot.payeeTap')(function* (user: MenuUser, parts: readonly string[], messageId: number) {
    const [, op = '', arg = ''] = parts;
    const canEdit = yield* canEditPayee(user);

    if (op === 's') {
        const shown = yield* payeeScreen(user, canEdit, null);
        yield* showScreen(user.chatId, messageId, shown);

        return Option.none<string>();
    }

    if (!canEdit) {
        return Option.some(menuText(user.locale, 'payeeOnlyApprover'));
    }

    if (op === 'e') {
        return (yield* askPayee(user, messageId, arg)) ? Option.none<string>() : stale(user);
    }

    const removal = removals[arg];

    if (!isDefined(removal)) {
        return stale(user);
    }

    const actorPersonId = yield* personIdOfTelegramUser(user.tgUserId);
    yield* savePayeeField({ communityId: user.communityId, actorPersonId, change: removal });
    const shown = yield* payeeScreen(user, canEdit, null);
    yield* showScreen(user.chatId, messageId, shown);

    return Option.none<string>();
});

export const handleBoardTap = Effect.fn('Bot.handleBoardTap')(function* (user: MenuUser, parts: readonly string[], messageId: number) {
    const [, op = '', id = '', page = '0'] = parts;

    if (op !== 'e') {
        yield* clearAdminState(user.tgUserId, { messageId, now: user.now });
    }

    switch (op) {
        case 'h': {
            const shown = yield* paymentsHomeScreen(user);
            yield* showScreen(user.chatId, messageId, shown);

            return Option.none<string>();
        }
        case 'b': {
            const sessionId = fromShortId(id);

            if (!isDefined(sessionId)) {
                return stale(user);
            }

            const shown = yield* boardScreen(user, sessionId, Number(page) || 0);
            yield* showScreen(user.chatId, messageId, shown);

            return Option.none<string>();
        }
        case 'm': {
            const personId = yield* personIdOfTelegramUser(user.tgUserId);
            const games = isDefined(personId) ? yield* payableGamesOf(personId, user.now) : [];
            yield* showScreen(user.chatId, messageId, payListScreen(user.locale, games));

            return Option.none<string>();
        }
        case 'p':
        case 'c':
        case 'k':
        case 'r': {
            return yield* personTap(user, parts, messageId);
        }
        case 's':
        case 'e':
        case 'd': {
            return yield* payeeTap(user, parts, messageId);
        }
        default: {
            return stale(user);
        }
    }
});

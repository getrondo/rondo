import { isDefined } from '@rnw-community/shared';
import { personIdOfTelegramUser } from '@rondo/core/identity/telegram-user';
import { clearAdminState } from '@rondo/core/menu/admin-state.repository';
import { markPaid, unmarkPaid } from '@rondo/core/payments/game-payment';
import { savePayeeField } from '@rondo/core/payments/payee';
import { boardOf, payableGamesOf } from '@rondo/core/payments/payment-board';
import { requireSession } from '@rondo/core/sessions/session.service';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { fromShortId } from '../../utils/from-short-id.util';
import { menuText } from '../menu-text';
import { showScreen } from '../show-screen';

import { boardScreen, paymentsHomeScreen } from './board.screens';
import { canEditPayee } from './can-edit-payee';
import { askPayee } from './payee-input';
import { payeeScreen } from './payee.screens';
import { payListScreen } from './payer.screens';

import type { MenuUser } from '../screen.interface';
import type { PayeeChange } from '@rondo/core/payments/payment.model';

const removals: Readonly<Record<string, PayeeChange>> = { c: { field: 'card', value: null } };

const stale = (user: MenuUser) => Option.some(menuText(user.locale, 'stale'));

const rowOf = Effect.fn('Bot.boardRowOf')(function* (user: MenuUser, sessionId: string, personShortId: string) {
    yield* requireSession(user.communityId, sessionId);
    const personId = fromShortId(personShortId);
    const board = yield* boardOf(sessionId);

    return Option.fromNullishOr(board.rows.find(row => row.payer.personId === personId));
});

// y marks paid and n takes the mark off: asking for a state that already holds changes nothing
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

    const target = {
        communityId: user.communityId,
        sessionId,
        personId: row.value.payer.personId,
        actorPersonId: yield* personIdOfTelegramUser(user.tgUserId)
    };

    if (op === 'y') {
        yield* markPaid(target, row.value.dueCents);
    } else {
        yield* unmarkPaid(target);
    }

    const shown = yield* boardScreen(user, sessionId, Number(page) || 0);
    yield* showScreen(user.chatId, messageId, shown);

    return Option.some(menuText(user.locale, op === 'y' ? 'payMarkedToast' : 'payUnmarkedToast', { name: row.value.payer.displayName }));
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
        case 'y':
        case 'n': {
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

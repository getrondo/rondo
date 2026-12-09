import { personIdOfTelegramUser } from '@rondo/core/identity/telegram-user';
import { saveAdminState, takeAwaiting } from '@rondo/core/menu/admin-state.repository';
import { savePayeeField } from '@rondo/core/payments/payee';
import { parseBic, parseCard, parseIban, parseRecipientName } from '@rondo/core/payments/payee-validation';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { menuText, type MenuKey } from '../menu-text';
import { showScreen } from '../show-screen';

import { canEditPayee } from './can-edit-payee';
import { payeeScreen } from './payee.screens';

import type { MenuUser } from '../screen.interface';
import type { AdminStateRow } from '@rondo/core/menu/admin-state.interface';
import type { PayeeChange } from '@rondo/core/payments/payment.model';

const payeeAwaited = 'payee';

const PayeeKindSchema = Schema.Literals(['n', 'i', 'b', 'c']);

const PayeeDraftSchema = Schema.Struct({ payee: PayeeKindSchema });

type PayeeKind = typeof PayeeKindSchema.Type;

const decodeDraft = Schema.decodeUnknownOption(PayeeDraftSchema);
const decodeKind = Schema.decodeUnknownOption(PayeeKindSchema);

const askKeys: Readonly<Record<PayeeKind, MenuKey>> = { n: 'payeeAskName', i: 'payeeAskIban', b: 'payeeAskBic', c: 'payeeAskCard' };

interface Parsed {
    readonly change: Option.Option<PayeeChange>;
    readonly refusal: MenuKey;
}

const parsedAs = (kind: PayeeKind, text: string): Parsed => {
    switch (kind) {
        case 'n': {
            return {
                change: parseRecipientName(text).pipe(Option.map((value): PayeeChange => ({ field: 'recipientName', value }))),
                refusal: 'payeeBadName'
            };
        }
        case 'i': {
            return {
                change: parseIban(text).pipe(Option.map((value): PayeeChange => ({ field: 'iban', value }))),
                refusal: 'payeeBadIban'
            };
        }
        case 'b': {
            return { change: parseBic(text).pipe(Option.map((value): PayeeChange => ({ field: 'bic', value }))), refusal: 'payeeBadBic' };
        }
        case 'c': {
            return {
                change: parseCard(text).pipe(Option.map((value): PayeeChange => ({ field: 'card', value }))),
                refusal: 'payeeBadCard'
            };
        }
        default: {
            return { change: Option.none(), refusal: 'payeeBadName' };
        }
    }
};

export const askPayee = Effect.fn('Bot.askPayee')(function* (user: MenuUser, messageId: number, field: string) {
    const kind = decodeKind(field);

    if (Option.isNone(kind)) {
        return false;
    }

    yield* saveAdminState({
        tgUserId: user.tgUserId,
        communityId: user.communityId,
        messageId,
        awaiting: payeeAwaited,
        draft: { payee: kind.value },
        now: user.now
    });
    yield* showScreen(user.chatId, messageId, {
        text: menuText(user.locale, askKeys[kind.value]),
        keyboard: [[{ text: menuText(user.locale, 'back'), callback_data: 'f:s' }]]
    });

    return true;
});

// What was typed is never logged or echoed: it may be an IBAN or a card
export const handlePayeeInput = Effect.fn('Bot.handlePayeeInput')(function* (user: MenuUser, row: AdminStateRow, text: string) {
    const draft = decodeDraft(row.draft);

    if (row.awaiting !== payeeAwaited || Option.isNone(draft)) {
        return false;
    }

    const canEdit = yield* canEditPayee(user);
    const parsed = parsedAs(draft.value.payee, text);

    if (canEdit && Option.isNone(parsed.change)) {
        const shown = yield* payeeScreen(user, canEdit, parsed.refusal);
        const messageId = yield* showScreen(user.chatId, null, shown);
        // Awaiting stays on the screen that was just sent, so its Back clears it
        yield* saveAdminState({
            tgUserId: user.tgUserId,
            communityId: user.communityId,
            messageId,
            awaiting: payeeAwaited,
            draft: row.draft,
            now: user.now
        });

        return true;
    }

    if (canEdit && Option.isSome(parsed.change)) {
        const actorPersonId = yield* personIdOfTelegramUser(user.tgUserId);
        yield* savePayeeField({ communityId: user.communityId, actorPersonId, change: parsed.change.value });
    }

    const taken = yield* takeAwaiting(user.tgUserId, row.revision, user.now);

    if (Option.isNone(taken) && !canEdit) {
        return false;
    }

    const shown = yield* payeeScreen(user, canEdit, canEdit ? 'payeeSaved' : null);
    yield* showScreen(user.chatId, null, shown);

    return true;
});

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import { formatSessionLabel } from '@rondo/core/i18n/messages';
import { hasSepa, payeeOf } from '@rondo/core/payments/payee';
import { boardOf, isPayableGame, paymentWindowDays } from '@rondo/core/payments/payment-board';
import { listSessions, requireSession } from '@rondo/core/sessions/session.service';
import { addDays } from '@rondo/core/utils/add-days.util';
import { escapeHtml } from '@rondo/telegram/format/html';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { buttonBudget } from '../../utils/button-budget.util';
import { fitLabel } from '../../utils/fit-label.util';
import { toShortId } from '../../utils/to-short-id.util';
import { navRow } from '../games.screen';
import { menuText } from '../menu-text';

import { euro, methodText, statusIcon } from './pay-format';

import type { MenuButton, MenuUser, Screen } from '../screen.interface';
import type { BoardRow, GamePrices } from '@rondo/core/payments/payment.model';

const perPage = 8;

const hasNoSepa = Effect.fn('Bot.hasNoSepa')(function* (communityId: string) {
    const found = yield* payeeOf(communityId);

    return !Option.exists(found, hasSepa);
});

export const paymentsHomeScreen = Effect.fn('Bot.paymentsHomeScreen')(function* (user: MenuUser) {
    const listed = yield* listSessions(user.communityId, {
        from: addDays(user.today, -paymentWindowDays.back),
        to: addDays(user.today, paymentWindowDays.ahead)
    });
    const games = listed.filter(game => isPayableGame(game));
    const missing = yield* hasNoSepa(user.communityId);

    return {
        text: [menuText(user.locale, 'payHomeTitle'), ...(missing ? ['', menuText(user.locale, 'payNoPayee')] : [])].join('\n'),
        keyboard: [
            ...games.map(game => [
                {
                    text: fitLabel(`💶 ${formatSessionLabel(user.locale, game)}`, buttonBudget(1)),
                    callback_data: `f:b:${toShortId(game.id)}:0`
                }
            ]),
            [{ text: menuText(user.locale, 'payDetailsButton'), callback_data: 'f:s' }],
            [{ text: menuText(user.locale, 'payMineButton'), callback_data: 'f:m' }],
            [{ text: menuText(user.locale, 'home_'), callback_data: 'm:h' }]
        ]
    } satisfies Screen;
});

const pricesLine = (user: MenuUser, prices: GamePrices): string => {
    const parts = [
        ...(isDefined(prices.field) ? [menuText(user.locale, 'payPriceField', { amount: euro(prices.field) })] : []),
        ...(isDefined(prices.gk) && prices.gk !== prices.field ? [menuText(user.locale, 'payPriceGk', { amount: euro(prices.gk) })] : [])
    ];

    return menuText(user.locale, 'payPrices', { prices: isEmptyArray(parts) ? '—' : parts.join(' · ') });
};

const methodSuffix = (user: MenuUser, row: BoardRow): string =>
    isDefined(row.payment) ? ` · ${methodText(user.locale, row.payment.method)}` : '';

const rowLine = (user: MenuUser, row: BoardRow, number: number): string => {
    const method = methodSuffix(user, row);
    const keeper = row.payer.role === 'gk' ? ' · 🧤' : '';
    const guest = row.payer.isGuest ? ` · ${menuText(user.locale, 'payGuest')}` : '';
    const outside = row.isExpected ? '' : ` · ${menuText(user.locale, 'payNotInSquad')}`;

    return `${number}. ${statusIcon(row.payment)} ${escapeHtml(row.payer.displayName)} — ${euro(row.dueCents)}${method}${keeper}${guest}${outside}`;
};

export const boardScreen = Effect.fn('Bot.boardScreen')(function* (user: MenuUser, sessionId: string, requestedPage: number) {
    const game = yield* requireSession(user.communityId, sessionId);
    const board = yield* boardOf(sessionId);
    const missing = yield* hasNoSepa(user.communityId);
    const pages = Math.max(1, Math.ceil(board.rows.length / perPage));
    const page = Math.min(Math.max(requestedPage, 0), pages - 1);
    const shown = board.rows.slice(page * perPage, (page + 1) * perPage);
    const id = toShortId(sessionId);
    const buttons: MenuButton[] = shown.map(row => ({
        text: fitLabel(`${statusIcon(row.payment)} ${row.payer.displayName}`, buttonBudget(2)),
        callback_data: `f:p:${id}:${toShortId(row.payer.personId)}:${page}`
    }));
    const paging: MenuButton[] = [
        ...(page > 0 ? [{ text: menuText(user.locale, 'previousPlayers'), callback_data: `f:b:${id}:${page - 1}` }] : []),
        ...(page + 1 < pages ? [{ text: menuText(user.locale, 'nextPlayers'), callback_data: `f:b:${id}:${page + 1}` }] : [])
    ];

    return {
        text: [
            menuText(user.locale, 'payBoardTitle', { label: escapeHtml(formatSessionLabel(user.locale, game)) }),
            pricesLine(user, board.prices),
            menuText(user.locale, 'payTotals', {
                expected: euro(board.totals.expected),
                claimed: euro(board.totals.claimed),
                confirmed: euro(board.totals.confirmed)
            }),
            menuText(user.locale, 'payLegend'),
            '',
            ...shown.map((row, index) => rowLine(user, row, page * perPage + index + 1)),
            ...(missing ? ['', menuText(user.locale, 'payNoPayee')] : [])
        ].join('\n'),
        keyboard: [
            ...Array.from({ length: Math.ceil(buttons.length / 2) }, (_unused, index) => buttons.slice(index * 2, index * 2 + 2)),
            ...(isNotEmptyArray(paging) ? [paging] : []),
            navRow(user.locale, `m:g:${id}`)
        ]
    } satisfies Screen;
});

export const personScreen = Effect.fn('Bot.personScreen')(function* (user: MenuUser, sessionId: string, row: BoardRow, page: number) {
    const game = yield* requireSession(user.communityId, sessionId);
    const id = toShortId(sessionId);
    const tail = `${id}:${toShortId(row.payer.personId)}:${page}`;
    const button = (key: 'payConfirmButton' | 'payCashButton' | 'payClearButton', op: 'c' | 'k' | 'r'): MenuButton[] => [
        { text: menuText(user.locale, key), callback_data: `f:${op}:${tail}` }
    ];
    const status = row.payment?.status;
    const actions = [
        ...(status === 'claimed' ? [button('payConfirmButton', 'c')] : []),
        ...(status === 'confirmed' ? [] : [button('payCashButton', 'k')]),
        ...(isDefined(row.payment) ? [button('payClearButton', 'r')] : [])
    ];
    const method = methodSuffix(user, row);

    return {
        text: [
            menuText(user.locale, 'payBoardTitle', { label: escapeHtml(formatSessionLabel(user.locale, game)) }),
            '',
            `${statusIcon(row.payment)} <b>${escapeHtml(row.payer.displayName)}</b> — ${euro(row.dueCents)}${method}`
        ].join('\n'),
        keyboard: [...actions, [{ text: menuText(user.locale, 'back'), callback_data: `f:b:${id}:${page}` }]]
    } satisfies Screen;
});

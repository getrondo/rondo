import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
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

import { euro, statusIcon } from './pay-format';

import type { MenuButton, MenuUser, Screen } from '../screen.interface';
import type { BoardRow } from '@rondo/core/payments/payment.model';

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

const nameOf = (row: BoardRow): string => `${row.payer.displayName}${row.payer.role === 'gk' ? ' 🧤' : ''}`;

const groupLine = (user: MenuUser, key: 'payGroupNone' | 'payGroupClaimed' | 'payGroupPaid', rows: readonly BoardRow[]): string[] =>
    isNotEmptyArray(rows) ? [menuText(user.locale, key, { names: rows.map(row => escapeHtml(nameOf(row))).join(', ') })] : [];

const groupsOf = (user: MenuUser, rows: readonly BoardRow[]): string[] => [
    ...groupLine(
        user,
        'payGroupNone',
        rows.filter(row => !isDefined(row.payment))
    ),
    ...groupLine(
        user,
        'payGroupClaimed',
        rows.filter(row => row.payment?.status === 'claimed')
    ),
    ...groupLine(
        user,
        'payGroupPaid',
        rows.filter(row => row.payment?.status === 'confirmed')
    )
];

// The button asks for the state it will leave behind, so a second tap on a stale screen changes nothing
const personButton = (row: BoardRow, id: string, page: number): MenuButton => ({
    text: fitLabel(`${statusIcon(row.payment)} ${nameOf(row)}`, buttonBudget(2)),
    callback_data: `f:${row.payment?.status === 'confirmed' ? 'n' : 'y'}:${id}:${toShortId(row.payer.personId)}:${page}`
});

export const boardScreen = Effect.fn('Bot.boardScreen')(function* (user: MenuUser, sessionId: string, requestedPage: number) {
    const game = yield* requireSession(user.communityId, sessionId);
    const board = yield* boardOf(sessionId);
    const missing = yield* hasNoSepa(user.communityId);
    const pages = Math.max(1, Math.ceil(board.rows.length / perPage));
    const page = Math.min(Math.max(requestedPage, 0), pages - 1);
    const id = toShortId(sessionId);
    const buttons = board.rows.slice(page * perPage, (page + 1) * perPage).map(row => personButton(row, id, page));
    const paging: MenuButton[] = [
        ...(page > 0 ? [{ text: menuText(user.locale, 'previousPlayers'), callback_data: `f:b:${id}:${page - 1}` }] : []),
        ...(page + 1 < pages ? [{ text: menuText(user.locale, 'nextPlayers'), callback_data: `f:b:${id}:${page + 1}` }] : [])
    ];

    return {
        text: [
            menuText(user.locale, 'payBoardTitle', { label: escapeHtml(formatSessionLabel(user.locale, game)) }),
            menuText(user.locale, 'payBoardTotals', {
                paid: String(board.totals.paid),
                expected: String(board.totals.expected),
                paidSum: euro(board.totals.paidCents),
                expectedSum: euro(board.totals.expectedCents)
            }),
            ...groupsOf(user, board.rows),
            menuText(user.locale, 'payBoardHint'),
            ...(missing ? ['', menuText(user.locale, 'payNoPayee')] : [])
        ].join('\n'),
        keyboard: [
            ...Array.from({ length: Math.ceil(buttons.length / 2) }, (_unused, index) => buttons.slice(index * 2, index * 2 + 2)),
            ...(isNotEmptyArray(paging) ? [paging] : []),
            navRow(user.locale, `m:g:${id}`)
        ]
    } satisfies Screen;
});

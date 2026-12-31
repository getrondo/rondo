import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    PollAudienceService,
    queueOf,
    SeatService,
    countOf,
    formatSessionLabel,
    text as message,
    minimumOf,
    isClosed,
    type SessionViewInterface,
    PollPostService,
    SessionService,
    CommunityService,
    SquadService
} from '@rondo/core';
import { hasOnlyAdminVotes, isDeletableSession } from '@rondo/core/sessions/delete-session';
import { teamName } from '@rondo/core/teams/lineup-post';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';

import { buttonBudget } from '../utils/button-budget.util';
import { fitLabel } from '../utils/fit-label.util';
import { labelWidth } from '../utils/label-width.util';
import { toShortId } from '../utils/to-short-id.util';

import { signedUpLine } from './home.screen';
import { menuText, type MenuKey } from './menu-text';
import { quotedTitles } from './new-game/audience';
import { recordRows } from './record/record.screens';
import { teamsData } from './teams/teams-callback';

import type { MenuButton, MenuUser, Screen } from './screen.interface';
import type { LocaleEnum } from '@rondo/contracts';

const namesPerPage = 8;
const full = buttonBudget(1);

const closedText: Readonly<Record<`${LocaleEnum}`, Readonly<Record<string, string>>>> = {
    uk: { played: 'Зіграно', cancelled: 'Скасовано', moved: 'Перенесено' },
    ru: { played: 'Сыграно', cancelled: 'Отменено', moved: 'Перенесено' }
};

export const navRow = (locale: `${LocaleEnum}`, back: string): MenuButton[] => [
    { text: menuText(locale, 'back'), callback_data: back },
    { text: menuText(locale, 'home_'), callback_data: 'm:h' }
];

const capitalized = (value: string): string => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

const names = (entries: readonly { readonly displayName: string }[]) => entries.map(entry => escapeHtml(entry.displayName)).join(', ');

interface CardState {
    readonly hasPoll: boolean;
    readonly canDelete: boolean;
    readonly privateOnly: boolean;
    readonly signed: number;
    readonly chats: readonly { readonly chatId: bigint; readonly title: string }[];
    readonly closedTo: readonly { readonly chatId: bigint; readonly title: string }[];
    readonly unknownTo: readonly { readonly chatId: bigint; readonly title: string; readonly token: string }[];
    readonly retry: RetryTarget | null;
    readonly page: number;
    readonly hasTeams: boolean;
}

const retryRoom = (user: MenuUser): number => full - labelWidth(menuText(user.locale, 'resendTo', { where: '«»' }));

export const retryLabel = (user: MenuUser, title: string | null): string =>
    isDefined(title)
        ? menuText(user.locale, 'retryCard', { where: `«${fitLabel(title, retryRoom(user))}»` })
        : menuText(user.locale, 'retryCardMe');

const actionRows = (user: MenuUser, game: SessionViewInterface, state: CardState): MenuButton[][] => {
    const id = toShortId(game.id);
    const button = (key: MenuKey, op: string): MenuButton => ({ text: menuText(user.locale, key), callback_data: `c:${op}:${id}` });
    const [firstChat] = state.chats;
    const retryChat = isDefined(state.retry) && state.retry !== 'me' ? state.retry : null;
    const retryTitle = state.chats.find(chat => String(chat.chatId) === retryChat?.chatId)?.title ?? '';
    const retryRows = isDefined(retryChat)
        ? [
              [
                  {
                      text: retryLabel(user, retryTitle),
                      callback_data: `c:pa:${id}:${retryChat.chatId}:${retryChat.topicId ?? ''}`
                  }
              ]
          ]
        : [[button('retryCardMe', 'pam')]];
    const offerRows = [
        ...(isDefined(firstChat)
            ? [
                  [
                      {
                          text: fitLabel(menuText(user.locale, 'postCard', { where: `«${firstChat.title}»` }), full),
                          callback_data: `c:p:${id}`
                      }
                  ]
              ]
            : []),
        [button('sendPollMe', 'pm')]
    ];
    const unposted = isDefined(state.retry) ? retryRows : offerRows;
    const postRows = state.hasPoll ? [] : unposted;
    const resend = state.privateOnly ? [[button('resendMe', 'pr')]] : [];
    const unknownRows = state.unknownTo.map(chat => [
        {
            text: menuText(user.locale, 'resendTo', {
                where: `«${fitLabel(chat.title, retryRoom(user))}»`
            }),
            callback_data: `c:fr:${id}:${toShortId(chat.token)}`
        }
    ]);
    const openRows = state.closedTo.map(chat => [
        { text: fitLabel(menuText(user.locale, 'openFor', { title: chat.title }), full), callback_data: `c:f:${id}:${chat.chatId}` }
    ]);
    const pages = Math.ceil(state.signed / namesPerPage);
    const paging = [
        ...(state.page > 0 ? [{ text: menuText(user.locale, 'previousPlayers'), callback_data: `m:g:${id}:${state.page - 1}` }] : []),
        ...(state.page + 1 < pages ? [{ text: menuText(user.locale, 'nextPlayers'), callback_data: `m:g:${id}:${state.page + 1}` }] : [])
    ];

    return [
        ...postRows,
        ...resend,
        ...unknownRows,
        ...openRows,
        [button('time', 't'), button('day', 'dd')],
        [button('place', 'v'), button('size', 'z')],
        ...(state.signed >= 2 || state.hasTeams
            ? [
                  [
                      {
                          text: state.hasTeams
                              ? `✏️ ${menuText(user.locale, 'teams').replace(/^\S+\s/u, '')}`
                              : menuText(user.locale, 'teams'),
                          callback_data: teamsData({ sessionId: game.id, version: 0, page: 0 }, 'O')
                      }
                  ]
              ]
            : []),
        [button('cancelGame', 'x')],
        ...(state.canDelete ? [[button('deleteGame', 'd')]] : []),
        ...(isNotEmptyArray(paging) ? [paging] : [])
    ];
};

const pollLine = (user: MenuUser, state: CardState, audience: readonly bigint[]): string[] => {
    const groups = state.chats.filter(chat => audience.includes(chat.chatId)).map(chat => chat.title);

    if (isNotEmptyArray(groups)) {
        return [menuText(user.locale, 'pollIn', { where: escapeHtml(quotedTitles(groups, user.locale)) })];
    }

    if (state.privateOnly) {
        return [menuText(user.locale, 'pollMine')];
    }

    return state.hasPoll ? [] : [menuText(user.locale, 'pollNone')];
};

export type RetryTarget = 'me' | { readonly chatId: string; readonly topicId: number | null };

export interface CardHeader {
    readonly text: string;
    readonly saysPoll: boolean;
    readonly retry?: RetryTarget;
}

const countLine = (user: MenuUser, game: SessionViewInterface, signedLine: string, signed: number): string => {
    if (signed === 0) {
        const places = isDefined(game.capacityMax) ? [countOf(user.locale, 'place', game.capacityMax)] : [];

        const minimum = `${message(user.locale, 'minimumWord').toLowerCase()} ${minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned)}`;

        return [menuText(user.locale, 'nobodyYet'), ...places, minimum].join(' · ');
    }

    const free =
        isDefined(game.capacityMax) && !isClosed(game.status)
            ? [menuText(user.locale, 'free', { free: Math.max(0, game.capacityMax - signed) })]
            : [];

    return [capitalized(signedLine), ...free].join(' · ');
};

const resultOf = (
    user: MenuUser,
    game: SessionViewInterface,
    result: {
        readonly teams: readonly { readonly ordinal: number; readonly rank: number | null; readonly badge: string }[];
        readonly squad: string;
    },
    isChoosing: boolean
): { readonly line: string; readonly rows: MenuButton[][] } | null => {
    const stored = result.teams;
    const hasStarted = game.startsAt.getTime() <= user.now.getTime() && game.status !== 'cancelled' && game.status !== 'moved';
    const isRanked = stored.some(entry => isDefined(entry.rank));
    const isCorrectable = !isRanked || user.now.getTime() <= game.startsAt.getTime() + 12 * 60 * 60_000;
    const base = { sessionId: game.id, version: 0, page: 0 };
    const nameAt = (index: number) => teamName(user.locale, stored[index]?.badge ?? '', index);

    if (!hasStarted || !isNotEmptyArray(stored)) {
        return null;
    }

    const winner = stored.findIndex(entry => entry.rank === 1);
    const isDraw = stored.every(entry => entry.rank === 1);
    const recorded = isDraw ? menuText(user.locale, 'recordedDraw') : menuText(user.locale, 'recordedWin', { team: nameAt(winner) });
    const choice = [
        ...Array.from({ length: Math.ceil(stored.length / 2) }, (_row, row) =>
            stored.slice(row * 2, row * 2 + 2).map((entry, index) => ({
                text: `${entry.badge} ${nameAt(row * 2 + index)}`,
                callback_data: teamsData(base, 'W', [entry.ordinal, result.squad])
            }))
        ),
        [{ text: menuText(user.locale, 'draw'), callback_data: teamsData(base, 'W', [0, result.squad]) }]
    ];
    const change = isCorrectable ? [[{ text: menuText(user.locale, 'changeResult'), callback_data: teamsData(base, 'W', ['c']) }]] : [];

    return {
        line: isRanked && !isChoosing ? recorded : menuText(user.locale, 'howPlayed'),
        rows: [
            ...(isRanked && !isChoosing ? change : choice),
            [
                { text: menuText(user.locale, 'whoPlayed'), callback_data: teamsData(base, 'e') },
                { text: menuText(user.locale, 'home_'), callback_data: 'm:h' }
            ]
        ]
    };
};

export const gameCardPage = Effect.fn('Bot.gameCardPage')(function* (
    user: MenuUser,
    sessionId: string,
    header: CardHeader | null,
    card: { readonly page: number; readonly isChoosing?: boolean }
) {
    const pollAudienceService = yield* PollAudienceService;
    const seatService = yield* SeatService;
    const squadService = yield* SquadService;
    const communityService = yield* CommunityService;
    const sessionService = yield* SessionService;
    const pollPostService = yield* PollPostService;

    const { page } = card;
    const game = yield* sessionService.require(user.communityId, sessionId);
    const roster = yield* seatService.roster(sessionId);
    const signed = roster.filter(entry => entry.status === 'in' && entry.role === 'field');
    const isUpcoming = game.localDate >= user.today && ['open', 'full', 'locked', 'draft'].includes(game.status);
    const chats = yield* communityService.postingChatsOf(user.communityId);
    const audience = (yield* pollAudienceService.audience(sessionId)).map(target => target.chatId);
    const isOpen = yield* pollPostService.hasOpenPoll(sessionId);
    const onlyAdmins = yield* hasOnlyAdminVotes(user.communityId, sessionId);
    const canDelete = yield* isDeletableSession(user.communityId, sessionId, user.today);
    const unknown = yield* pollAudienceService.unknownForwardsOf(sessionId);
    const stored = yield* squadService.storedTeams(sessionId);
    const result = resultOf(user, game, { teams: stored, squad: yield* squadService.fingerprint(sessionId) }, card.isChoosing === true);
    const state: CardState = {
        hasPoll: isNotEmptyArray(audience) || isOpen,
        canDelete,
        privateOnly: isOpen && onlyAdmins && isNotEmptyArray(audience) && audience.every(chatId => chatId > 0n),
        signed: signed.length,
        chats,
        closedTo: isOpen
            ? chats.filter(chat => !audience.includes(chat.chatId) && !unknown.some(claim => claim.chatId === chat.chatId))
            : [],
        unknownTo: isOpen
            ? chats.flatMap(chat =>
                  unknown
                      .filter(claim => claim.chatId === chat.chatId && !audience.includes(chat.chatId))
                      .map(claim => ({ chatId: chat.chatId, title: chat.title, token: claim.token }))
              )
            : [],
        retry: header?.retry ?? null,
        page,
        hasTeams: isNotEmptyArray(stored)
    };
    const waiting = queueOf(roster);
    const keepers = roster.filter(entry => entry.status === 'in' && entry.role === 'gk');
    const closed = closedText[user.locale][game.status];
    const signedLine = yield* signedUpLine(user, game);
    const shown = signed.slice(page * namesPerPage, page * namesPerPage + namesPerPage);
    const title = `⚽ <b>${escapeHtml(formatSessionLabel(user.locale, game))}</b>`;
    const lines = isDefined(result)
        ? [...(isDefined(header) ? [header.text, ''] : []), title, '', result.line]
        : [
              ...(isDefined(header) ? [header.text, ''] : []),
              ...(isUpcoming
                  ? state.unknownTo
                        .map(chat => menuText(user.locale, 'uncertainForward', { where: escapeHtml(`«${chat.title}»`) }))
                        .filter(line => header?.text.includes(line) !== true)
                  : []),
              title,
              ...(isDefined(closed) ? [closed] : []),
              ...(isUpcoming && header?.saysPoll !== true ? pollLine(user, state, audience) : []),
              countLine(user, game, signedLine, signed.length),
              ...shown.map((entry, index) => `${page * namesPerPage + index + 1}. ${escapeHtml(entry.displayName)}`),
              ...(isNotEmptyArray(waiting) ? [`${menuText(user.locale, 'waiting')}: ${names(waiting)}`] : []),
              ...(isNotEmptyArray(keepers) ? [`${menuText(user.locale, 'keepers')}: ${names(keepers)}`] : [])
          ];

    const recording = yield* recordRows(user, sessionId, isDefined(result));

    return {
        text: lines.join('\n'),
        keyboard: isDefined(result)
            ? [...result.rows.slice(0, -1), ...recording, ...result.rows.slice(-1)]
            : [
                  ...(isUpcoming ? actionRows(user, game, state) : []),
                  ...(isUpcoming && state.hasTeams ? recording : []),
                  navRow(user.locale, 'm:gl')
              ]
    } satisfies Screen;
});

export const gameCardScreen = (user: MenuUser, sessionId: string, header: CardHeader | null) =>
    gameCardPage(user, sessionId, header, { page: 0 });

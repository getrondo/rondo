import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { gameCallback } from '../../@generic/util/game-callback.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';
import { namesPerPage } from '../constant/names-per-page.constant.ts';
import { retryLabel } from '../util/retry-label.util.ts';
import { retryRoom } from '../util/retry-room.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { CardStateInterface } from '../interface/card-state.interface.ts';
import type { SessionViewInterface } from '@rondo/core';

const pageButtons = (user: MenuUserInterface, state: CardStateInterface, id: string) => {
    const pages = Math.ceil(state.signed / namesPerPage);
    const paging = [
        ...(state.page > 0
            ? [{ text: menuText(user.locale, 'previousPlayers'), callback_data: menuCallback.build('g', id, state.page - 1) }]
            : []),
        ...(state.page + 1 < pages
            ? [{ text: menuText(user.locale, 'nextPlayers'), callback_data: menuCallback.build('g', id, state.page + 1) }]
            : [])
    ];

    return paging;
};

export const actionRows = (user: MenuUserInterface, game: SessionViewInterface, state: CardStateInterface): MenuButtonInterface[][] => {
    const id = toShortId(game.id);
    const button = (key: MenuKeyType, op: string): MenuButtonInterface => ({
        text: menuText(user.locale, key),
        callback_data: gameCallback.build(op, id)
    });
    const [firstChat] = state.chats;
    const retryChat = isDefined(state.retry) && state.retry !== 'me' ? state.retry : null;
    const retryTitle = state.chats.find(chat => String(chat.chatId) === retryChat?.chatId)?.title ?? '';
    const retryRows = isDefined(retryChat)
        ? [
              [
                  {
                      text: retryLabel(user, retryTitle),
                      callback_data: gameCallback.build('pa', id, retryChat.chatId, retryChat.topicId ?? '')
                  }
              ]
          ]
        : [[button('retryCardMe', 'pam')]];
    const offerRows = [
        ...(isDefined(firstChat)
            ? [
                  [
                      {
                          text: fitLabel(menuText(user.locale, 'postCard', { where: `«${firstChat.title}»` }), buttonWidth),
                          callback_data: gameCallback.build('p', id)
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
            callback_data: gameCallback.build('fr', id, toShortId(chat.token))
        }
    ]);
    const openRows = state.closedTo.map(chat => [
        {
            text: fitLabel(menuText(user.locale, 'openFor', { title: chat.title }), buttonWidth),
            callback_data: gameCallback.build('f', id, chat.chatId)
        }
    ]);
    const paging = pageButtons(user, state, id);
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
                          callback_data: teamsCallback.build({ sessionId: game.id, version: 0, page: 0 }, 'O')
                      }
                  ]
              ]
            : []),
        [button('cancelGame', 'x')],
        ...(state.canDelete ? [[button('deleteGame', 'd')]] : []),
        ...(isNotEmptyArray(paging) ? [paging] : [])
    ];
};

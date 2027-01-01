import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { quoted, countOf, minimumLine, minimumOf, isClosed, formatSessionLabel, type SessionViewInterface } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { signupScreen } from '../../@generic/screen/signup.screen.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';
import { navRow } from '../util/nav-row.util.ts';

import { actionRows } from './action-rows.screen.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardHeaderInterface } from '../interface/card-header.interface.ts';
import type { CardStateInterface } from '../interface/card-state.interface.ts';
import type { resultOf } from '../util/result-of.util.ts';
import type { LocaleEnum } from '@rondo/contracts';
import type * as Predicate from 'effect/Predicate';

type Names = readonly { readonly displayName: string }[];
type ClosedStatus = Predicate.Refinement.Out<typeof isClosed>;

const closedText: Readonly<Record<LocaleEnum, Record<ClosedStatus, string>>> = {
    uk: { played: 'Зіграно', cancelled: 'Скасовано', moved: 'Перенесено' },
    en: { played: 'Played', cancelled: 'Cancelled', moved: 'Rescheduled' },
    de: { played: 'Gespielt', cancelled: 'Abgesagt', moved: 'Verschoben' }
};

const pollLine = (user: MenuUserInterface, state: CardStateInterface, audience: readonly bigint[]): string[] => {
    const groups = state.chats.filter(chat => audience.includes(chat.chatId)).map(chat => chat.title);

    if (isNotEmptyArray(groups)) {
        return [menuText(user.locale, 'pollIn', { where: escapeHtml(quotedTitles(groups, user.locale)) })];
    }

    if (state.privateOnly) {
        return [menuText(user.locale, 'pollMine')];
    }

    return state.hasPoll ? [] : [menuText(user.locale, 'pollNone')];
};

const capitalized = (value: string): string => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

const countLine = ({
    user,
    game,
    signedLine,
    signed
}: {
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly signedLine: string;
    readonly signed: number;
}): string => {
    const minimum = minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned);
    if (signed === 0) {
        const places = isDefined(game.capacityMax) ? [countOf(user.locale, 'place', game.capacityMax)] : [];
        return [menuText(user.locale, 'nobodyYet'), ...places].join(' · ');
    }

    const missing = minimum - signed;
    if (missing > 0 && !isClosed(game.status)) {
        return [capitalized(signedLine), menuText(user.locale, 'belowMinimum', { missing })].join(' · ');
    }
    if (isDefined(game.capacityMax) && signed > game.capacityMax && !isClosed(game.status)) {
        return [capitalized(signedLine), menuText(user.locale, 'overLimit', { count: signed - game.capacityMax })].join(' · ');
    }
    const free =
        isDefined(game.capacityMax) && !isClosed(game.status)
            ? [menuText(user.locale, 'free', { free: Math.max(0, game.capacityMax - signed) })]
            : [];

    return [capitalized(signedLine), ...free].join(' · ');
};

export const gameCardScreen = ({
    helperCount = 0,
    user,
    game,
    signed,
    keepers,
    waiting,
    result,
    state: details,
    audience,
    header,
    signedLine,
    recording,
    isUpcoming
}: {
    readonly isUpcoming: boolean;
    readonly helperCount?: number;
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly signed: Names;
    readonly keepers: Names;
    readonly waiting: Names;
    readonly result: ReturnType<typeof resultOf>;
    readonly state: Omit<CardStateInterface, 'signed'>;
    readonly audience: readonly bigint[];
    readonly header: CardHeaderInterface | null;
    readonly signedLine: string;
    readonly recording: ScreenInterface['keyboard'];
}) => {
    const state = { ...details, signed: signed.length };
    const closed = isClosed(game.status) ? closedText[user.locale][game.status] : null;

    let room = 3000 - (header?.text.length ?? 0);
    const names = (entries: Names) => {
        const shown: string[] = [];
        for (const { displayName } of entries) {
            if (displayName.length + 2 > room) {
                shown.push(menuText(user.locale, 'moreNames', { count: entries.length - shown.length }));
                break;
            }
            shown.push(escapeHtml(displayName));
            room -= displayName.length + 2;
        }
        return shown.join(', ');
    };
    const title = `⚽ <b>${escapeHtml(formatSessionLabel(user.locale, game))}</b>`;
    const headerLines = isDefined(header)
        ? [header.text, ...(state.hasPoll && header.pollChanged === true ? [menuText(user.locale, 'pollUnchanged')] : []), '']
        : [];
    const lines = isDefined(result)
        ? [...headerLines, title, '', result.line]
        : [
              ...headerLines,
              ...(isUpcoming
                  ? state.unknownTo
                        .map(chat => menuText(user.locale, 'uncertainForward', { where: escapeHtml(quoted(user.locale, chat.title)) }))
                        .filter(line => header?.text.includes(line) !== true)
                  : []),
              title,
              ...(isDefined(closed) ? [closed] : []),
              ...(isUpcoming && header?.saysPoll !== true ? pollLine(user, state, audience) : []),
              countLine({ user, game, signedLine, signed: signed.length }),
              ...(isUpcoming ? [minimumLine(user.locale, game)] : []),
              ...(isNotEmptyArray(signed) ? [names(signed)] : []),
              ...(isNotEmptyArray(waiting) ? [`${menuText(user.locale, 'waiting')}: ${names(waiting)}`] : []),
              ...(isNotEmptyArray(keepers) ? [`${menuText(user.locale, 'keepers')}: ${names(keepers)}`] : [])
          ];

    return {
        text: lines.join('\n'),
        keyboard: isDefined(result)
            ? [...result.rows.slice(0, -1), ...recording, ...result.rows.slice(-1)]
            : [
                  ...(helperCount > 0 ? [[signupScreen.ask(user.locale, game.id, { count: helperCount, card: true })]] : []),
                  ...(isUpcoming ? actionRows(user, game, { ...state, recording }) : []),
                  navRow(user.locale, menuCallback.build('ga'), isUpcoming ? 'allGames' : 'back')
              ]
    } satisfies ScreenInterface;
};

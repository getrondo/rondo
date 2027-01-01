import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { type LocaleEnum, SignupRoleEnum, SignupStatusEnum } from '@rondo/contracts';
import {
    quoted,
    countOf,
    text as message,
    minimumOf,
    isClosed,
    queueOf,
    formatSessionLabel,
    type SessionViewInterface,
    type SeatService
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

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
import type * as Effect from 'effect/Effect';
import type * as Predicate from 'effect/Predicate';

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
    if (signed === 0) {
        const places = isDefined(game.capacityMax) ? [countOf(user.locale, 'place', game.capacityMax)] : [];

        const minimum = `${message(user.locale, 'minimumWord').toLowerCase()}\u00A0${minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned)}`;

        return [menuText(user.locale, 'nobodyYet'), ...places, minimum].join(' · ');
    }

    const missing = minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned) - signed;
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
    user,
    game,
    roster,
    result,
    state: details,
    audience,
    header,
    signedLine,
    recording
}: {
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly roster: Effect.Success<ReturnType<SeatService['Service']['roster']>>;
    readonly result: ReturnType<typeof resultOf>;
    readonly state: Omit<CardStateInterface, 'signed'>;
    readonly audience: readonly bigint[];
    readonly header: CardHeaderInterface | null;
    readonly signedLine: string;
    readonly recording: ScreenInterface['keyboard'];
}) => {
    const signed = roster.filter(entry => entry.status === SignupStatusEnum.IN && entry.role === SignupRoleEnum.FIELD);
    const state = { ...details, signed: signed.length };
    const isUpcoming = game.localDate >= user.today && !isClosed(game.status);
    const waiting = queueOf(roster);
    const keepers = roster.filter(entry => entry.status === SignupStatusEnum.IN && entry.role === SignupRoleEnum.GK);
    const closed = isClosed(game.status) ? closedText[user.locale][game.status] : null;

    let room = 3000 - (header?.text.length ?? 0);
    const names = (entries: readonly { readonly displayName: string }[]) => {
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
              ...(isNotEmptyArray(signed) ? [names(signed)] : []),
              ...(isNotEmptyArray(waiting) ? [`${menuText(user.locale, 'waiting')}: ${names(waiting)}`] : []),
              ...(isNotEmptyArray(keepers) ? [`${menuText(user.locale, 'keepers')}: ${names(keepers)}`] : [])
          ];

    return {
        text: lines.join('\n'),
        keyboard: isDefined(result)
            ? [...result.rows.slice(0, -1), ...recording, ...result.rows.slice(-1)]
            : [...(isUpcoming ? actionRows(user, game, { ...state, recording }) : []), navRow(user.locale, menuCallback.build('gl'))]
    } satisfies ScreenInterface;
};

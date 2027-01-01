import { isNotEmptyArray, isDefined, isNotEmptyString } from '@rnw-community/shared';
import { CancelReasonEnum } from '@rondo/contracts';
import {
    toShortId,
    type SessionViewInterface,
    timeChoices,
    dayChoices,
    rankVenues,
    minimumLine,
    minimumOf,
    placeSizes,
    text as message,
    countOf,
    cancelReasonText,
    formatSessionLabel
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { gameCallback } from '../../@generic/util/game-callback.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { navRow } from '../util/nav-row.util.ts';
import { venuePage } from '../util/venue-page.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { GameListViewType } from '../type/game-list-view.type.ts';

type ButtonOf = (text: string, choice: string, arg: string) => MenuButtonInterface;

interface ListContext {
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly data: NewGameDataInterface;
    readonly page: number;
    readonly button: ButtonOf;
}

const reasons = Object.values(CancelReasonEnum);

const full = buttonBudget(1);

const newPlaceSizes = [14, 18, 22];

const chunk = (buttons: readonly MenuButtonInterface[], size: number): MenuButtonInterface[][] =>
    Array.from({ length: Math.ceil(buttons.length / size) }, (_, index) => buttons.slice(index * size, index * size + size));

const capitalized = (value: string): string => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

const timeRows = ({ user, game, data, button }: ListContext) => {
    const times = timeChoices(data.history, game.venueId, { localDate: game.localDate, current: game.localTime }).filter(
        time => time !== game.localTime && (game.localDate !== data.today || time > data.nowTime)
    );

    return isNotEmptyArray(times)
        ? chunk(
              times.map(time => button(time, 'ts', time.replace(':', ''))),
              3
          )
        : [[button(menuText(user.locale, 'otherDay'), 'dd', '')]];
};

const dayRows = ({ user, game, data, button }: ListContext) => {
    const days = dayChoices(data.history, data.today, { today: false })
        .toSorted()
        .filter(day => day !== game.localDate);
    const withToday = game.localDate !== data.today && data.nowTime < game.localTime;
    const today = menuText(user.locale, 'todayLabel', { date: dayLabel(user.locale, data.today).replace(/^\S+ /u, '') });

    return [
        ...chunk(
            days.map(day => button(dayLabel(user.locale, day), 'ds', day.replaceAll('-', ''))),
            2
        ),
        ...(withToday ? [[button(today, 'ds', data.today.replaceAll('-', ''))]] : [])
    ];
};

const placeRows = ({ user, game, data, button }: ListContext) => {
    const others = data.venues.filter(venue => venue.id !== game.venueId);
    const top = rankVenues(data.history, others, game.localDate).slice(0, 3);

    return [
        ...top.map(venue => [button(fitLabel(venue.name, full), 'vs', toShortId(venue.id))]),
        [
            ...(others.length > top.length ? [button(menuText(user.locale, 'allPlacesButton'), 'vl', '0')] : []),
            button(menuText(user.locale, 'newPlace'), 'vn', '')
        ]
    ];
};

const venueRows = ({ user, game, data, page, button }: ListContext) => {
    const { shown, pages } = venuePage(
        data.venues.filter(venue => venue.id !== game.venueId),
        page
    );

    return [
        ...shown.map(venue => [button(fitLabel(venue.name, full), 'vs', toShortId(venue.id))]),
        ...(isNotEmptyArray(pages) ? [pages.map(entry => button(entry.label, 'vl', String(entry.page)))] : []),
        [button(menuText(user.locale, 'newPlace'), 'vn', '')]
    ];
};

const sizeRows = ({ user, game, data, button }: ListContext) => {
    const current = game.capacityMax;
    const minimum = minimumOf(game.capacityMin, current, game.fieldsPlanned);
    const known = placeSizes(data.history, game.venueId);
    const sizes = (isNotEmptyArray(known) ? known : newPlaceSizes).filter(size => size !== current).toSorted((left, right) => left - right);
    const step = isDefined(current)
        ? [
              [
                  ...(current > 1 ? [button('−1', 'zs', String(current - 1))] : []),
                  button(`${message(user.locale, 'maximumShort')} ${current}`, 'z', ''),
                  ...(current < 99 ? [button('+1', 'zs', String(current + 1))] : [])
              ]
          ]
        : [];

    return [
        ...step,
        [
            ...(minimum > 1 ? [button('−1', 'zi', String(minimum - 1))] : []),
            button(`${message(user.locale, 'minimumShort')} ${minimum}`, 'z', ''),
            ...(minimum < 99 ? [button('+1', 'zi', String(minimum + 1))] : [])
        ],
        ...chunk(
            sizes.map(size => button(countOf(user.locale, 'place', size), 'zs', String(size))),
            3
        ),
        ...(isDefined(current) ? [[button(menuText(user.locale, 'noLimit'), 'zs', '0')]] : [])
    ];
};

const rowsOf: Readonly<Record<GameListViewType, (context: ListContext) => MenuButtonInterface[][]>> = {
    time: timeRows,
    day: dayRows,
    place: placeRows,
    venues: venueRows,
    venue_name: () => [],
    size: sizeRows,
    cancel: ({ user, button }) => reasons.map(reason => [button(capitalized(cancelReasonText(user.locale, reason)), 'xr', reason)])
};

const prompts: Readonly<Record<GameListViewType, MenuKeyType>> = {
    time: 'pickTime',
    day: 'pickDay',
    place: 'pickGamePlace',
    venues: 'allPlaces',
    venue_name: 'newPlaceName',
    size: 'pickSize',
    cancel: 'cancelWhy'
};

export const gameListScreen = ({
    user,
    game,
    data,
    list,
    revision
}: {
    readonly revision: number;
    readonly user: MenuUserInterface;
    readonly game: SessionViewInterface;
    readonly data: NewGameDataInterface;
    readonly list: {
        readonly view: GameListViewType;
        readonly page: number;
        readonly notice: MenuKeyType | 'minimumSaved' | null;
    };
}): ScreenInterface => {
    const id = toShortId(game.id);
    const maximum = `${menuText(user.locale, 'maximumWord')} ${game.capacityMax ?? '♾'}`;
    const minimum = minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned);
    const button: ButtonOf = (text, pick, arg) => ({
        text,
        callback_data: gameCallback.build(
            pick,
            id,
            ...(isNotEmptyString(arg) ? [arg] : []),
            ...(pick === 'zi' ? [revision, minimum, game.capacityMax ?? 0] : [])
        )
    });
    const back = list.view === 'venues' || list.view === 'venue_name' ? gameCallback.build('v', id) : menuCallback.build('g', id);

    return {
        text: [
            ...(list.notice === 'minimumSaved' ? [`${minimumLine(user.locale, game, '✅')} · ${maximum}`] : []),
            `⚽ <b>${escapeHtml(formatSessionLabel(user.locale, game))}</b>`,
            ...(list.notice === 'minimumSaved' ? [] : [menuText(user.locale, list.notice ?? prompts[list.view])]),
            ...(list.view === 'size' && !isDefined(list.notice) ? [`${maximum} · ${message(user.locale, 'minimumWord')} ${minimum}`] : [])
        ].join('\n'),
        keyboard: [
            ...(list.notice === 'minimumSaved' ? [[button(menuText(user.locale, 'minimumNotice'), 'zm', '')]] : []),
            ...rowsOf[list.view]({ user, game, data, page: list.page, button }),
            navRow(user.locale, back)
        ]
    };
};

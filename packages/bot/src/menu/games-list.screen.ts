import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { formatSessionLabel } from '@rondo/core/i18n/messages';
import { listSessions } from '@rondo/core/sessions/session.service';
import { addDays } from '@rondo/core/utils/add-days.util';
import * as Effect from 'effect/Effect';

import { buttonBudget } from '../utils/button-budget.util';
import { fitLabel } from '../utils/fit-label.util';
import { toShortId } from '../utils/to-short-id.util';

import { upcomingGames } from './home.screen';
import { menuText } from './menu-text';

import type { MenuButton, MenuUser, Screen } from './screen.interface';
import type { LocaleEnum } from '@rondo/contracts';
import type { SessionView } from '@rondo/core/sessions/session.model';

const pastShown = 5;
const full = buttonBudget(1);

const gameButton = (locale: `${LocaleEnum}`, game: SessionView): MenuButton[] => [
    {
        text: fitLabel(`${game.status === 'cancelled' ? '✖️ ' : ''}${formatSessionLabel(locale, game)}`, full),
        callback_data: `m:g:${toShortId(game.id)}`
    }
];

const pastGames = Effect.fn('Bot.pastGames')(function* (user: MenuUser) {
    const recent = yield* listSessions(user.communityId, { from: addDays(user.today, -180), to: addDays(user.today, -1) });

    return recent
        .filter(game => isDefined(game.venueName))
        .slice(-pastShown)
        .toSorted((left, right) => right.localDate.localeCompare(left.localDate));
});

export const gamesScreen = Effect.fn('Bot.gamesScreen')(function* (user: MenuUser) {
    const upcoming = yield* upcomingGames(user);
    const past = yield* pastGames(user);
    const empty = !isNotEmptyArray(upcoming) && !isNotEmptyArray(past);

    return {
        text: empty ? `${menuText(user.locale, 'gamesTitle')}\n${menuText(user.locale, 'noneYet')}` : menuText(user.locale, 'gamesTitle'),
        keyboard: [
            ...upcoming.map(game => gameButton(user.locale, game)),
            ...(isNotEmptyArray(past) ? [[{ text: menuText(user.locale, 'pastGames'), callback_data: 'm:gp' }]] : []),
            [{ text: menuText(user.locale, 'newGame'), callback_data: 'm:ng' }],
            [{ text: menuText(user.locale, 'home_'), callback_data: 'm:h' }]
        ]
    } satisfies Screen;
});

export const pastGamesScreen = Effect.fn('Bot.pastGamesScreen')(function* (user: MenuUser) {
    const past = yield* pastGames(user);

    return {
        text: menuText(user.locale, 'pastGames'),
        keyboard: [...past.map(game => gameButton(user.locale, game)), [{ text: menuText(user.locale, 'back'), callback_data: 'm:gl' }]]
    } satisfies Screen;
});

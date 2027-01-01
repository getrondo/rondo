import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    toShortId,
    type SessionViewInterface,
    formatSessionLabel,
    SessionService,
    addDays,
    CommunityService,
    GroupSettingsService
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { languageButton } from '../../@generic/util/language-button.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import { GameListService } from './game-list.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';

export class HomeService extends Context.Service<HomeService>()('@rondo/bot/HomeService', {
    make: Effect.gen(function* () {
        const sessionService = yield* SessionService;
        const communityService = yield* CommunityService;
        const groupSettingsService = yield* GroupSettingsService;

        const { signedUpLine, upcomingGames } = yield* GameListService;

        const nextGameLine = Effect.fn('HomeService.nextGameLine')(function* (
            user: MenuUserInterface,
            next: SessionViewInterface | undefined
        ) {
            return isDefined(next)
                ? `${menuText(user.locale, 'nextGame')}: <b>${escapeHtml(formatSessionLabel(user.locale, next))}</b>, ${yield* signedUpLine(user, next)}`
                : menuText(user.locale, 'noGames');
        });

        const startScreen = Effect.fn('HomeService.startScreen')(function* (user: MenuUserInterface, firstName: string) {
            const upcoming = yield* upcomingGames(user);
            const played = yield* sessionService.list(user.communityId, { from: addDays(user.today, -180), to: user.today });
            const games =
                isNotEmptyArray(upcoming) || isNotEmptyArray(played)
                    ? [{ text: menuText(user.locale, 'games'), callback_data: menuCallback.build('gl') }]
                    : [];

            return {
                text: menuText(user.locale, 'startHello', { name: escapeHtml(firstName) }),
                keyboard: [
                    [{ text: menuText(user.locale, 'newGame'), callback_data: menuCallback.build('ng') }, ...games],
                    [languageButton(user.locale)]
                ]
            } satisfies ScreenInterface;
        });

        const homeScreen = Effect.fn('HomeService.homeScreen')(function* (user: MenuUserInterface) {
            const profile = yield* communityService.profile(user.communityId);
            const [next] = yield* upcomingGames(user);
            const name = Option.match(profile, { onNone: () => '', onSome: value => value.name });
            const nextLine = yield* nextGameLine(user, next);
            const groups = [
                ...(yield* communityService.linkedChatsOf(user.communityId)),
                ...(yield* groupSettingsService.knownChatsOf(user.communityId))
            ];

            return {
                text: [menuText(user.locale, 'home', { name: escapeHtml(name) }), '', nextLine].join('\n'),
                keyboard: [
                    [
                        { text: menuText(user.locale, 'newGame'), callback_data: menuCallback.build('ng') },
                        { text: menuText(user.locale, 'games'), callback_data: menuCallback.build('gl') }
                    ],
                    ...(isDefined(next)
                        ? [
                              [
                                  {
                                      text: fitLabel(`⚽ ${formatSessionLabel(user.locale, next)}`, buttonBudget(1)),
                                      callback_data: menuCallback.build('g', toShortId(next.id))
                                  }
                              ]
                          ]
                        : []),
                    ...(isNotEmptyArray(groups)
                        ? [[{ text: menuText(user.locale, 'groupsButton'), callback_data: groupCallback.build('a') }]]
                        : []),
                    [languageButton(user.locale)]
                ]
            } satisfies ScreenInterface;
        });

        return { startScreen, homeScreen };
    })
}) {
    static readonly layer = Layer.effect(HomeService, HomeService.make);
}

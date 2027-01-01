import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    toShortId,
    type SessionViewInterface,
    formatSessionLabel,
    SessionService,
    addDays,
    CommunityService,
    AccessService,
    SignupPreferenceService,
    GroupSettingsService
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { languageButton } from '../../@generic/util/language-button.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { signupCallback } from '../../@generic/util/signup-callback.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';

import { GameListService } from './game-list.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';

export class HomeService extends Context.Service<HomeService>()('@rondo/bot/HomeService', {
    make: Effect.gen(function* () {
        const { mutedCommunities } = yield* DialogService;
        const access = yield* AccessService;
        const { menuUserOf } = yield* PrivateChatService;
        const sessionService = yield* SessionService;
        const communityService = yield* CommunityService;
        const groupSettingsService = yield* GroupSettingsService;

        const preferences = yield* SignupPreferenceService;
        const settingsRow = Effect.fn('HomeService.settingsRow')(function* ({ locale, tgUserId }: MenuUserInterface) {
            const me = { text: menuText(locale, 'signupPersonal'), callback_data: signupCallback.open() };
            const member = yield* preferences.member(tgUserId);
            return [...(isDefined(member) ? [me] : []), languageButton(locale)];
        });
        const { signedUpLine, upcomingGames } = yield* GameListService;

        const nextGameLine = Effect.fn('HomeService.nextGameLine')(function* (
            user: MenuUserInterface,
            next: SessionViewInterface | undefined
        ) {
            return isDefined(next)
                ? `${menuText(user.locale, 'nextGame')}: <b>${escapeHtml(formatSessionLabel(user.locale, next))}</b>, ${yield* signedUpLine(user, next)}`
                : menuText(user.locale, 'noGames');
        });

        const resumeRow = Effect.fn('HomeService.resumeRow')(function* (user: MenuUserInterface) {
            const muted = yield* mutedCommunities(user.tgUserId);
            if (!isNotEmptyArray(muted)) {
                return [];
            }
            const ids = yield* access.communityIdsOf(user.tgUserId);
            const label = menuText(user.locale, 'offerResume');
            return muted
                .filter(group => ids.includes(group.id))
                .map(group => [
                    {
                        text: ids.length > 1 ? fitLabel(`${label} · ${group.name}`, buttonWidth) : label,
                        callback_data: menuCallback.build('offers', group.id)
                    }
                ]);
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
                    ...(yield* resumeRow(user)),
                    yield* settingsRow(user)
                ]
            } satisfies ScreenInterface;
        });

        const homeScreen = Effect.fn('HomeService.homeScreen')(function* (origin: MenuUserInterface) {
            // Home buttons carry no community and always open the default community
            const user = isDefined(origin.communityName)
                ? yield* menuUserOf({ id: origin.chatId }, origin.locale).pipe(Effect.map(Option.getOrElse(() => origin)))
                : origin;
            const profile = yield* communityService.profile(user.communityId);
            const games = yield* upcomingGames(user);
            const [next] = games;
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
                    ...(games.length > 1 && isDefined(next)
                        ? [
                              [
                                  {
                                      text: fitLabel(`⚽ ${formatSessionLabel(user.locale, next)}`, buttonWidth),
                                      callback_data: menuCallback.build('g', toShortId(next.id))
                                  }
                              ]
                          ]
                        : []),
                    ...(isNotEmptyArray(groups)
                        ? [[{ text: menuText(user.locale, 'groupsButton'), callback_data: groupCallback.build('a') }]]
                        : []),
                    ...(yield* resumeRow(user)),
                    yield* settingsRow(user)
                ]
            } satisfies ScreenInterface;
        });

        return { startScreen, homeScreen };
    })
}) {
    static readonly layer = Layer.effect(HomeService, HomeService.make);
}

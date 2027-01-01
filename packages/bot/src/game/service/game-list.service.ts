import { isDefined, isNotEmptyArray, isString } from '@rnw-community/shared';
import { type SessionIdType, type LocaleEnum, SessionStatusEnum } from '@rondo/contracts';
import {
    canChangeFields,
    SignupNoticeService,
    toShortId,
    type SessionViewInterface,
    formatSessionLabel,
    SessionService,
    addDays,
    SeatService,
    SessionDeletionService,
    PollAudienceService,
    SquadService,
    CommunityService,
    PollPostService
} from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { RecordMenuService } from '../../record/service/record-menu.service.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';
import { gameCardScreen } from '../screen/game-card.screen.ts';
import { resultOf } from '../util/result-of.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardHeaderInterface } from '../interface/card-header.interface.ts';
import type { CardStateInterface } from '../interface/card-state.interface.ts';

const pastShown = 5;

const gameButton = (locale: LocaleEnum, game: SessionViewInterface): MenuButtonInterface[] => [
    {
        text: fitLabel(`${game.status === SessionStatusEnum.CANCELLED ? '✖️ ' : ''}${formatSessionLabel(locale, game)}`, buttonWidth),
        callback_data: menuCallback.build('g', toShortId(game.id))
    }
];

const openStatuses = new Set([SessionStatusEnum.OPEN, SessionStatusEnum.FULL, SessionStatusEnum.LOCKED, SessionStatusEnum.DRAFT]);

export class GameListService extends Context.Service<GameListService>()('@rondo/bot/GameListService', {
    make: Effect.gen(function* () {
        const sessionService = yield* SessionService;
        const seatService = yield* SeatService;
        const helpers = yield* SignupNoticeService;
        const sessionDeletionService = yield* SessionDeletionService;
        const pollAudienceService = yield* PollAudienceService;
        const squadService = yield* SquadService;
        const communityService = yield* CommunityService;
        const pollPostService = yield* PollPostService;
        const { recordRows, cardRules } = yield* RecordMenuService;

        const pastGames = Effect.fn('GameListService.pastGames')(function* (user: MenuUserInterface) {
            const recent = yield* sessionService.list(user.communityId, { from: addDays(user.today, -180), to: user.today });

            return recent
                .filter(game => (game.localDate === user.today ? game.status === SessionStatusEnum.PLAYED : isDefined(game.venueName)))
                .slice(-pastShown)
                .toSorted((left, right) => right.localDate.localeCompare(left.localDate));
        });

        const upcomingGames = Effect.fn('GameListService.upcomingGames')(function* (user: MenuUserInterface) {
            const games = yield* sessionService.list(user.communityId, { from: user.today, to: addDays(user.today, 60) });

            return games.filter(game => openStatuses.has(game.status));
        });

        const pastGamesScreen = Effect.fn('GameListService.pastGamesScreen')(function* (user: MenuUserInterface) {
            const past = yield* pastGames(user);

            return {
                text: menuText(user.locale, 'pastGames'),
                keyboard: [
                    ...past.map(game => gameButton(user.locale, game)),
                    [{ text: menuText(user.locale, 'back'), callback_data: menuCallback.build('ga') }]
                ]
            } satisfies ScreenInterface;
        });

        const signedUpLine = Effect.fn('GameListService.signedUpLine')(function* (
            user: MenuUserInterface,
            game: SessionViewInterface,
            total?: number
        ) {
            const count = total ?? (yield* seatService.taken(game.id));
            return isDefined(game.capacityMax)
                ? menuText(user.locale, 'signedUpOf', { count, max: game.capacityMax })
                : menuText(user.locale, 'signedUp', { count });
        });

        const gameCardPage = Effect.fn('GameListService.gameCardPage')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            { header = null, isChoosing }: { readonly header?: CardHeaderInterface | null; readonly isChoosing?: boolean }
        ) {
            const game = yield* sessionService.require(user.communityId, sessionId);
            const roster = yield* seatService.players(sessionId);
            const chats = yield* communityService.postingChatsOf(user.communityId);
            const audience = (yield* pollAudienceService.audience(sessionId)).map(target => target.chatId);
            const isOpen = yield* pollPostService.hasOpenPoll(sessionId);
            const onlyAdmins = yield* sessionDeletionService.hasOnlyAdminVotes(user.communityId, sessionId);
            const canDelete = yield* sessionDeletionService.isDeletable(user.communityId, sessionId, user.today);
            const unknown = yield* pollAudienceService.unknownForwardsOf(sessionId);
            const stored = yield* squadService.storedTeams(sessionId);
            const isUpcoming = game.localDate >= user.today && openStatuses.has(game.status);
            const result = resultOf({
                user,
                game,
                result: { teams: stored, squad: yield* squadService.fingerprint(sessionId) },
                isUpcoming,
                isChoosing: isChoosing === true
            });
            const state: Omit<CardStateInterface, 'signed'> = {
                hasPoll: isNotEmptyArray(audience) || isOpen,
                canDelete,
                privateOnly: isOpen && onlyAdmins && isNotEmptyArray(audience) && audience.every(chatId => chatId > 0n),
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
                hasTeams: isNotEmptyArray(stored)
            };
            const signedLine = yield* signedUpLine(user, game, roster.signed.length);
            const recording = yield* recordRows({
                user,
                game,
                teamCount: stored.length,
                hasStarted: !canChangeFields(game, user.now)
            });
            const helperCount = yield* helpers.candidates(game, user.now, { adminId: user.tgUserId, roster });
            const data = { user, game, ...roster, result, state, audience, header, signedLine, recording, isUpcoming };
            return gameCardScreen({ ...data, helperCount });
        });

        const gamesScreen = Effect.fn('GameListService.gamesScreen')(function* (user: MenuUserInterface, listOnly?: boolean) {
            const upcoming = yield* upcomingGames(user);
            const [only] = upcoming;
            if (listOnly !== true && upcoming.length === 1 && isDefined(only)) {
                const card = yield* gameCardPage(user, only.id, {}).pipe(Effect.catchTag('ActionFailedError', () => Effect.succeed(null)));
                if (isDefined(card)) {
                    return card;
                }
            }
            const past = yield* pastGames(user);
            const empty = !isNotEmptyArray(upcoming) && !isNotEmptyArray(past);

            return {
                text: empty
                    ? `${menuText(user.locale, 'gamesTitle')}\n${menuText(user.locale, 'noneYet')}`
                    : menuText(user.locale, 'gamesTitle'),
                keyboard: [
                    ...upcoming.map(game => gameButton(user.locale, game)),
                    ...(isNotEmptyArray(past)
                        ? [[{ text: menuText(user.locale, 'pastGames'), callback_data: menuCallback.build('gp') }]]
                        : []),
                    [{ text: menuText(user.locale, 'newGame'), callback_data: menuCallback.build('ng') }],
                    [{ text: menuText(user.locale, 'home_'), callback_data: menuCallback.build('h') }]
                ]
            } satisfies ScreenInterface;
        });

        const rulesPage = Effect.fn('GameListService.rulesPage')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            args: readonly string[]
        ) {
            const result = yield* cardRules(user, sessionId, args);
            if (!isDefined(result)) {
                return null;
            }
            if (isString(result)) {
                const view = yield* gameCardPage(user, sessionId, { header: { text: result, saysPoll: false } });
                return { view, awaiting: false };
            }
            return { view: result, awaiting: args[0] === 'm' || args[0] === 'l' };
        });

        return { upcomingGames, gamesScreen, pastGamesScreen, signedUpLine, gameCardPage, rulesPage };
    })
}) {
    static readonly layer = Layer.effect(GameListService, GameListService.make);
}

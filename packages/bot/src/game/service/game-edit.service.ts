import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { ActionSchema, type DraftSchema } from '@rondo/contracts';
import { ActionSummaryService, VenueService } from '@rondo/core';
import { VenueStatusEnum } from '@rondo/db';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { awaitingOfView } from '../constant/awaiting-of-view.constant.ts';
import { gameListScreen } from '../screen/game-list.screen.ts';
import { sessionOf } from '../util/session-of.util.ts';

import { GameCreationService } from './game-creation.service.ts';
import { GamePreviewService } from './game-preview.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
type GameListInput = Parameters<typeof gameListScreen>[0];

interface ScreenAtInterface {
    readonly messageId: number | null;
    readonly expected: number | null;
}

const encodeAction = Schema.encodeEffect(ActionSchema, { onExcessProperty: 'error' });

export class GameEditService extends Context.Service<GameEditService>()('@rondo/bot/GameEditService', {
    make: Effect.gen(function* () {
        const venues = yield* VenueService;
        const { loadNewGameData } = yield* GameCreationService;
        const dialogService = yield* DialogService;
        const actionSummaryService = yield* ActionSummaryService;

        const { withPreview, confirmScreen } = yield* GamePreviewService;
        const { showScreen } = yield* PrivateChatService;
        const { showPoll } = yield* ApprovalService;

        const typedPlace = Effect.fn('GameEditService.typedPlace')(function* (user: MenuUserInterface, text: string, allowNew: boolean) {
            const name = text.trim().replaceAll(/\s+/gu, ' ');
            const known = yield* venues.findByName(user.communityId, name);
            if (known?.status === VenueStatusEnum.ACTIVE) {
                return { _tag: 'change', change: { venueId: known.id } } as const;
            }
            if (!allowNew || !isNotEmptyString(name)) {
                return null;
            }
            return { _tag: 'change', change: { newVenueName: known?.name ?? name } } as const;
        });

        const saveGameDraft = (user: MenuUserInterface, draft: typeof DraftSchema.cases.game.Type, at: ScreenAtInterface) =>
            dialogService.write({ ...user, messageId: at.messageId, awaiting: awaitingOfView[draft.view] ?? null, draft }, at.expected);

        const placeScreen = Effect.fn('GameEditService.placeScreen')(function* (
            user: MenuUserInterface,
            at: ScreenAtInterface & { readonly revision: number },
            shownId: number
        ) {
            if (shownId !== at.messageId) {
                yield* dialogService.moveMessage(user.tgUserId, shownId, at.revision);
            }
        });

        const showConfirm = Effect.fn('GameEditService.showConfirm')(function* ({
            user,
            proposed,
            prepared = false,
            at,
            notice = null
        }: {
            readonly user: MenuUserInterface;
            readonly proposed: typeof ActionSchema.Type;
            readonly prepared?: boolean;
            readonly at: ScreenAtInterface;
            readonly notice?: string | null;
        }) {
            const action = prepared ? proposed : yield* withPreview(user, proposed);
            const sessionId = sessionOf(action);
            if (!isDefined(sessionId)) {
                return;
            }
            const encoded = yield* encodeAction(action).pipe(Effect.orDie);
            const summary =
                action._tag === 'announce_session' ? yield* actionSummaryService.describe(action, user.locale, user.communityId) : null;
            const draft: typeof DraftSchema.cases.game.Type = {
                flow: 'game',
                view: 'confirm',
                page: 0,
                sessionId,
                action: encoded,
                summary
            };
            const saved = yield* saveGameDraft(user, draft, at);

            if (Option.isNone(saved)) {
                return;
            }

            const screen = yield* confirmScreen({ user, action, sessionId, revision: saved.value.revision, notice });
            const shownId = yield* showScreen(user.chatId, at.messageId, screen);
            yield* placeScreen(user, { ...at, revision: saved.value.revision }, shownId);
            yield* showPoll(user.tgUserId, action);
        });

        const showGameList = Effect.fn('GameEditService.showGameList')(function* ({
            user,
            game,
            data,
            list
        }: {
            readonly user: MenuUserInterface;
            readonly game: GameListInput['game'];
            readonly data?: GameListInput['data'];
            readonly list: GameListInput['list'] & { readonly at: ScreenAtInterface };
        }) {
            const draft: typeof DraftSchema.cases.game.Type = {
                flow: 'game',
                view: list.view,
                page: list.page,
                sessionId: game.id,
                action: null,
                summary: null
            };
            const saved = yield* saveGameDraft(user, draft, list.at);

            if (Option.isNone(saved)) {
                return;
            }

            const shownId = yield* showScreen(
                user.chatId,
                list.at.messageId,
                gameListScreen({ user, game, data: data ?? (yield* loadNewGameData(user)), list, revision: saved.value.revision })
            );
            yield* placeScreen(user, { ...list.at, revision: saved.value.revision }, shownId);
        });

        return { typedPlace, showConfirm, showGameList };
    })
}) {
    static readonly layer = Layer.effect(GameEditService, GameEditService.make);
}

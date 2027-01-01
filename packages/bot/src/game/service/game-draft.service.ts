import { isDefined } from '@rnw-community/shared';
import { ActionSummaryService, PollTemplateService, SessionService, refusedAsNone, minimumOf } from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureText } from '../../@generic/util/failure-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { newGameScreen } from '../screen/new-game.screen.ts';
import { actionOf } from '../util/action-of.util.ts';
import { audienceOfDraft } from '../util/audience-of-draft.util.ts';
import { awaitingOf } from '../util/awaiting-of.util.ts';
import { decodeNewDraft } from '../util/decode-new-draft.util.ts';
import { draftMinimum } from '../util/draft-minimum.util.ts';
import { startDraft } from '../util/start-draft.util.ts';

import { GameCreationService } from './game-creation.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { ActionSchema, DraftSchema } from '@rondo/contracts';

const targetsOf = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): (typeof DraftSchema.cases.new.Type)['targets'] =>
    audienceOfDraft(draft, data).map(id => {
        const chat = data.chats.find(entry => entry.id === id);

        return { id, title: chat?.title ?? '', topicId: chat?.topicId ?? null };
    });

export class GameDraftService extends Context.Service<GameDraftService>()('@rondo/bot/GameDraftService', {
    make: Effect.gen(function* () {
        const dialogService = yield* DialogService;
        const actionSummaryService = yield* ActionSummaryService;
        const pollTemplateService = yield* PollTemplateService;
        const sessionService = yield* SessionService;

        const { showScreen, clearKeyboard } = yield* PrivateChatService;
        const { loadNewGameData } = yield* GameCreationService;

        const pollOf = Effect.fn('GameDraftService.pollOf')(function* (user: MenuUserInterface, draft: typeof DraftSchema.cases.new.Type) {
            if (isDefined(draft.sessionId)) {
                const target = yield* sessionService.require(user.communityId, draft.sessionId);

                return yield* pollTemplateService.format(user.communityId, target, null);
            }

            const display = yield* actionSummaryService.displayOfVenue(draft.venueId, user.communityId);
            const game = {
                localDate: draft.localDate ?? '',
                localTime: draft.localTime ?? '',
                fieldsPlanned: draft.fields,
                capacityMax: draft.places
            };

            return yield* pollTemplateService.format(user.communityId, { ...game, ...display }, draft.note);
        });

        const withSummary = Effect.fn('GameDraftService.withSummary')(function* (
            user: MenuUserInterface,
            draft: typeof DraftSchema.cases.new.Type,
            data: NewGameDataInterface
        ) {
            if (draft.view !== 'main') {
                return draft;
            }

            return yield* actionSummaryService.describe(actionOf(draft, true, data), user.locale, user.communityId).pipe(
                Effect.map(summary => ({ ...draft, summary })),
                Effect.catchTag('ActionFailedError', error =>
                    Effect.succeed({
                        ...draft,
                        summary: null,
                        notice: failureText(user.locale, error.failure).text
                    })
                )
            );
        });

        const previewOf = Effect.fn('GameDraftService.previewOf')(function* (
            user: MenuUserInterface,
            draft: typeof DraftSchema.cases.new.Type,
            data: NewGameDataInterface
        ) {
            const poll = yield* pollOf(user, draft).pipe(refusedAsNone);
            const minimum = isDefined(draft.sessionId)
                ? yield* sessionService
                      .require(user.communityId, draft.sessionId)
                      .pipe(Effect.map(game => minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned)))
                : draftMinimum(draft, data);
            return { poll: Option.getOrNull(poll), minimum };
        });

        const presentNewGame = Effect.fn('GameDraftService.presentNewGame')(function* ({
            user,
            draft,
            data,
            at
        }: {
            readonly user: MenuUserInterface;
            readonly draft: typeof DraftSchema.cases.new.Type;
            readonly data: NewGameDataInterface;
            readonly at: { readonly messageId: number | null; readonly expected: number | null };
        }) {
            const { messageId } = at;
            const minimum = draft.view === 'main' || isDefined(draft.minimum) ? draftMinimum(draft, data) : null;
            const prepared = yield* withSummary(user, { ...draft, minimum, targets: targetsOf(draft, data) }, data);
            const saved = yield* dialogService.write({ ...user, messageId, awaiting: awaitingOf(prepared), draft: prepared }, at.expected);

            if (Option.isNone(saved)) {
                return;
            }

            const preview = prepared.view === 'main' ? yield* previewOf(user, prepared, data) : null;
            const screen = newGameScreen({ user, draft: prepared, data, revision: saved.value.revision, preview });
            const shownId = yield* showScreen(user.chatId, messageId, screen);

            if (shownId !== messageId) {
                yield* dialogService.moveMessage(user.tgUserId, shownId, saved.value.revision);
            }
        });

        const openNewGame = Effect.fn('GameDraftService.openNewGame')(function* (user: MenuUserInterface, messageId: number | null) {
            const data = yield* loadNewGameData(user);

            yield* presentNewGame({ user, draft: startDraft(data), data, at: { messageId, expected: null } });
        });

        const clearOld = (user: MenuUserInterface, messageId: number | null) =>
            isDefined(messageId) ? clearKeyboard(user.chatId, messageId) : Effect.void;

        const liveDraftElsewhere = Effect.fn('GameDraftService.liveDraftElsewhere')(function* (user: MenuUserInterface, messageId: number) {
            const state = yield* dialogService.load(user.tgUserId, user.now);

            return state.pipe(
                Option.filter(row => isDefined(row.messageId) && row.messageId !== messageId),
                Option.filter(row => Option.isSome(decodeNewDraft(row.draft)))
            );
        });

        const continueNewGame = Effect.fn('GameDraftService.continueNewGame')(function* (user: MenuUserInterface, messageId: number) {
            const live = yield* liveDraftElsewhere(user, messageId);
            const draft = live.pipe(Option.flatMap(row => decodeNewDraft(row.draft)));

            if (Option.isNone(live) || Option.isNone(draft)) {
                return yield* openNewGame(user, messageId);
            }

            const data = yield* loadNewGameData(user);
            yield* clearOld(user, live.value.messageId);

            return yield* presentNewGame({ user, draft: draft.value, data, at: { messageId, expected: live.value.revision } });
        });

        // The approver changes what another admin prepared, as their own new game
        const openNewGameFrom = Effect.fn('GameDraftService.openNewGameFrom')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.cases.create_session.Type
        ) {
            const data = yield* loadNewGameData(user);
            const draft = startDraft(data, action);
            yield* presentNewGame({ user, draft, data, at: { messageId: null, expected: null } });
        });

        const reopenNewGame = Effect.fn('GameDraftService.reopenNewGame')(function* (user: MenuUserInterface) {
            const state = yield* dialogService.load(user.tgUserId, user.now);
            const draft = state.pipe(Option.flatMap(row => decodeNewDraft(row.draft)));

            if (Option.isSome(draft)) {
                const data = yield* loadNewGameData(user);
                const row = Option.getOrNull(state);
                yield* clearOld(user, row?.messageId ?? null);
                yield* presentNewGame({ user, draft: draft.value, data, at: { messageId: null, expected: row?.revision ?? null } });
            }
        });

        return { presentNewGame, openNewGame, clearOld, liveDraftElsewhere, continueNewGame, openNewGameFrom, reopenNewGame };
    })
}) {
    static readonly layer = Layer.effect(GameDraftService, GameDraftService.make);
}

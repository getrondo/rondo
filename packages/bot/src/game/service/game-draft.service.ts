import { isDefined } from '@rnw-community/shared';
import {
    GameRulesService,
    gameDurationMinutes,
    addMillis,
    instantOf,
    localTimeOf,
    ActionSummaryService,
    PollTemplateService,
    SessionService,
    refusedAsNone
} from '@rondo/core';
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
        const rules = yield* GameRulesService;

        const { showScreen, showRevoked, clearKeyboard } = yield* PrivateChatService;
        const { loadNewGameData, draftFromAction } = yield* GameCreationService;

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
            if (draft.view !== 'main' || isDefined(draft.rule)) {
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
            draft: typeof DraftSchema.cases.new.Type
        ) {
            const poll = isDefined(draft.rule) ? Option.none() : yield* pollOf(user, draft).pipe(refusedAsNone);
            if (isDefined(draft.sessionId)) {
                const game = yield* sessionService.require(user.communityId, draft.sessionId);
                return {
                    poll: Option.getOrNull(poll),
                    timeRange: `${game.localTime}–${game.endTime}`
                };
            }
            const start = instantOf(draft.localDate ?? user.today, draft.localTime ?? user.nowTime, user.timezone);
            const end = addMillis(start, (draft.settings?.duration ?? gameDurationMinutes) * 60_000);
            return {
                poll: Option.getOrNull(poll),
                timeRange: `${draft.localTime}–${localTimeOf(end, user.timezone)}`
            };
        });

        const withDefaults = Effect.fn('GameDraftService.withDefaults')(function* (
            user: MenuUserInterface,
            draft: typeof DraftSchema.cases.new.Type
        ) {
            if (
                isDefined(draft.sessionId) ||
                (isDefined(draft.settings) && draft.sized) ||
                !isDefined(draft.localDate) ||
                !isDefined(draft.localTime) ||
                draft.view !== 'main'
            ) {
                return draft;
            }
            const { fields, ...settings } =
                draft.chosenFields === true && isDefined(draft.settings)
                    ? { ...draft.settings, fields: draft.fields ?? 1 }
                    : yield* rules.defaults({
                          ...user,
                          localDate: draft.localDate,
                          localTime: draft.localTime,
                          venueId: draft.venueId
                      });
            const booked = draft.chosenFields === true ? (draft.fields ?? 1) : fields;
            const size = draft.custom
                ? {}
                : yield* rules.sizeForFields({
                      communityId: user.communityId,
                      venueId: draft.venueId,
                      fields: booked,
                      startsAt: instantOf(draft.localDate, draft.localTime, user.timezone)
                  });
            return { ...draft, ...size, sized: true, settings: draft.settings ?? settings, fields: booked };
        });

        const prepareDraft = Effect.fn('GameDraftService.prepareDraft')(function* (
            user: MenuUserInterface,
            draft: typeof DraftSchema.cases.new.Type,
            data: NewGameDataInterface
        ) {
            const filled = yield* withDefaults(user, draft);
            const minimum = filled.view === 'main' || isDefined(filled.minimum) ? draftMinimum(filled, data) : null;
            return yield* withSummary(user, { ...filled, minimum, targets: targetsOf(draft, data) }, data);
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
            readonly at: { readonly messageId: number | null; readonly expected: number | null; readonly offerAt?: Date | undefined };
        }) {
            const { messageId } = at;
            const prepared = yield* prepareDraft(user, draft, data);
            const saved = yield* dialogService.write(
                { ...user, messageId, offerAt: at.offerAt, awaiting: awaitingOf(prepared), draft: prepared },
                at.expected
            );

            if (Option.isNone(saved)) {
                return false;
            }

            const preview = prepared.view === 'main' ? yield* previewOf(user, prepared) : null;
            const screen = newGameScreen({ user, draft: prepared, data, revision: saved.value.revision, preview });
            const shownId = yield* showScreen(user.chatId, messageId, screen);

            if (shownId !== messageId) {
                yield* dialogService.moveMessage(user.tgUserId, shownId, saved.value.revision);
            }
            return true;
        });

        const openNewGame = Effect.fn('GameDraftService.openNewGame')(function* (user: MenuUserInterface, messageId: number | null) {
            const data = yield* loadNewGameData(user);

            yield* presentNewGame({ user, draft: startDraft(data), data, at: { messageId, expected: null } });
        });

        // The approver edits the request as their own new game
        const openNewGameFrom = Effect.fn('GameDraftService.openNewGameFrom')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.cases.create_session.Type
        ) {
            const { draft, data } = yield* draftFromAction(user, action);
            yield* presentNewGame({ user, draft, data, at: { messageId: null, expected: null } });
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

        const continueNewGame = Effect.fn('GameDraftService.continueNewGame')(function* (
            user: MenuUserInterface,
            messageId: number | null
        ) {
            const live = isDefined(messageId)
                ? yield* liveDraftElsewhere(user, messageId)
                : yield* dialogService.load(user.tgUserId, user.now);
            const draft = live.pipe(Option.flatMap(row => decodeNewDraft(row.draft)));

            if (Option.isNone(live) || Option.isNone(draft)) {
                if (isDefined(messageId)) {
                    yield* openNewGame(user, messageId);
                }
                return;
            }

            if (live.value.communityId !== user.communityId) {
                yield* showRevoked(user, messageId);
                return;
            }
            const data = yield* loadNewGameData(user);
            yield* clearOld(user, live.value.messageId);
            yield* presentNewGame({ user, draft: draft.value, data, at: { messageId, expected: live.value.revision } });
        });

        return {
            prepareDraft,
            previewOf,
            presentNewGame,
            openNewGame,
            openNewGameFrom,
            clearOld,
            liveDraftElsewhere,
            continueNewGame
        };
    })
}) {
    static readonly layer = Layer.effect(GameDraftService, GameDraftService.make);
}

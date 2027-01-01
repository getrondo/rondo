import { isNotEmptyArray, isDefined, isNotEmptyString } from '@rnw-community/shared';
import { type PersonIdType, type ActionSchema, type DraftSchema, VenueKindEnum } from '@rondo/contracts';
import { CommunityService, GroupSettingsService, GameHistoryService, addDays, VenueService, TelegramAccountService } from '@rondo/core';
import { VenueStatusEnum } from '@rondo/db';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { emptyDraft } from '../constant/empty-draft.constant.ts';
import { applyOp } from '../util/apply-op.util.ts';
import { parseMapLink } from '../util/parse-map-link.util.ts';
import { withVenue } from '../util/with-venue.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { TypedInputInterface } from '../interface/typed-input.interface.ts';

const weeklyKinds = [VenueKindEnum.TRAINING] as const;

const historyDays = 400;

const locate = (input: TypedInputInterface) => {
    if (isDefined(input.location)) {
        return { lat: input.location.lat, lng: input.location.lng };
    }

    const text = input.text?.trim() ?? '';
    const link = parseMapLink(text);

    if (isDefined(link)) {
        return { mapUrl: link.url, ...(isDefined(link.lat) && isDefined(link.lng) ? { lat: link.lat, lng: link.lng } : {}) };
    }

    return /^https?:\/\//iu.test(text) || !isNotEmptyString(text) ? null : { address: text };
};

export class GameCreationService extends Context.Service<GameCreationService>()('@rondo/bot/GameCreationService', {
    make: Effect.gen(function* () {
        const communityService = yield* CommunityService;
        const groupSettingsService = yield* GroupSettingsService;
        const gameHistoryService = yield* GameHistoryService;
        const venueService = yield* VenueService;
        const telegramAccountService = yield* TelegramAccountService;

        const loadNewGameData = Effect.fn('GameCreationService.loadNewGameData')(function* (user: MenuUserInterface) {
            const history = yield* gameHistoryService.football(user.communityId, addDays(user.today, -historyDays), weeklyKinds);
            const planned = yield* gameHistoryService.planned(user.communityId, user.today);
            const venues = yield* gameHistoryService.venueChoices(user.communityId, weeklyKinds);
            const linked = yield* communityService.postingChatsOf(user.communityId);
            const known = yield* groupSettingsService.knownChatsOf(user.communityId);
            const chats = linked.map(chat => ({
                id: String(chat.chatId),
                title: chat.title,
                topicId: chat.topicId,
                weekdays: known.find(({ chatId }) => BigInt(chatId) === chat.chatId)?.weekdays ?? []
            }));
            const lastChatId = yield* gameHistoryService.lastPollChatOf(user.tgUserId);
            const created = yield* gameHistoryService.createdBy(user.tgUserId);

            return {
                history,
                planned,
                venues,
                today: user.today,
                nowTime: user.nowTime,
                hasGroup: isNotEmptyArray(chats),
                chats,
                selfChatId: String(user.tgUserId),
                lastChatId,
                locale: user.locale,
                typingHint: created < 3
            } satisfies NewGameDataInterface;
        });

        const draftFromAction = Effect.fn('GameCreationService.draftFromAction')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.cases.create_session.Type
        ) {
            const data = yield* loadNewGameData(user);
            const audience = isDefined(action.chatId) && data.chats.some(chat => chat.id === action.chatId) ? [action.chatId] : [];
            const draft: typeof DraftSchema.cases.new.Type = {
                ...emptyDraft,
                localDate: action.localDate,
                localTime: action.localTime,
                venueId: action.venueId,
                fields: action.fieldsPlanned ?? null,
                settings: action.settings,
                chosenFields: true,
                chosenRules: true,
                minimum: action.capacityMin,
                places: action.capacityMax,
                sized: true,
                custom: action.customCapacity ?? true,
                note: action.note ?? null,
                audience
            };

            return { draft, data };
        });

        const placeOfName = Effect.fn('GameCreationService.placeOfName')(function* (
            user: MenuUserInterface,
            name: string,
            actorPersonId: PersonIdType | null
        ) {
            const known = yield* venueService.findByName(user.communityId, name);

            if (isDefined(known)) {
                if (known.status !== VenueStatusEnum.ACTIVE) {
                    yield* venueService.update({
                        communityId: user.communityId,
                        venueId: known.id,
                        patch: { active: true },
                        actorPersonId
                    });
                }

                return known.id;
            }

            return yield* venueService.create({ communityId: user.communityId, name, actorPersonId });
        });

        const applyPlaceInput = Effect.fn('GameCreationService.applyPlaceInput')(function* (
            user: MenuUserInterface,
            draft: typeof DraftSchema.cases.new.Type,
            input: TypedInputInterface
        ) {
            const actorPersonId = yield* telegramAccountService.personIdOf(user.tgUserId);
            const data = yield* loadNewGameData(user);

            if (draft.view === 'venue_name') {
                const name = input.text?.trim() ?? '';

                return yield* placeOfName(user, name, actorPersonId).pipe(
                    Effect.map(venueId => {
                        const located = data.venues.find(entry => entry.id === venueId)?.located ?? false;

                        return withVenue({ draft, venueId, view: located ? null : 'map' });
                    }),
                    Effect.catchTag('ActionFailedError', () => Effect.succeed({ ...draft, notice: 'newPlaceName' }))
                );
            }

            const patch = locate(input);

            if (!isDefined(patch) || !isDefined(draft.venueId)) {
                return { ...draft, notice: 'badLink' };
            }

            yield* venueService.update({ communityId: user.communityId, venueId: draft.venueId, patch, actorPersonId });

            return applyOp(draft, { op: 'ms', arg: '' }, data);
        });

        return { loadNewGameData, draftFromAction, placeOfName, applyPlaceInput };
    })
}) {
    static readonly layer = Layer.effect(GameCreationService, GameCreationService.make);
}

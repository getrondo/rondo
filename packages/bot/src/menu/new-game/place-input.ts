import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { VenueService, TelegramAccountService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { parseMapLink } from '../../utils/parse-map-link.util';

import { loadNewGameData } from './new-game.data';
import { applyOp, withVenue } from './new-game.flow';

import type { MenuUser } from '../screen.interface';
import type { TypedInput } from './draft';
import type { DraftSchema } from '@rondo/contracts';

export const placeOfName = Effect.fn('Bot.placeOfName')(function* (user: MenuUser, name: string, actorPersonId: string | null) {
    const venueService = yield* VenueService;

    const known = yield* venueService.findByName(user.communityId, name);

    if (isDefined(known)) {
        if (known.status !== 'active') {
            yield* venueService.update({ communityId: user.communityId, venueId: known.id, patch: { active: true }, actorPersonId });
        }

        return known.id;
    }

    return yield* venueService.create({ communityId: user.communityId, name, actorPersonId });
});

const locate = (input: TypedInput) => {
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

export const applyPlaceInput = Effect.fn('Bot.applyPlaceInput')(function* (
    user: MenuUser,
    draft: typeof DraftSchema.cases.new.Type,
    input: TypedInput
) {
    const telegramAccountService = yield* TelegramAccountService;

    const venueService = yield* VenueService;

    const actorPersonId = yield* telegramAccountService.personIdOf(user.tgUserId);
    const data = yield* loadNewGameData(user);

    if (draft.view === 'venue_name') {
        const name = input.text?.trim() ?? '';

        return yield* placeOfName(user, name, actorPersonId).pipe(
            Effect.map(venueId => {
                const located = data.venues.find(entry => entry.id === venueId)?.located ?? false;

                return withVenue(draft, venueId, data, located ? null : 'map');
            }),
            Effect.catchTag('ActionFailedError', () => Effect.succeed({ ...draft, notice: 'newPlaceName' }))
        );
    }

    const patch = locate(input);

    if (!isDefined(patch) || !isDefined(draft.venueId)) {
        return { ...draft, notice: 'badLink' };
    }

    yield* venueService.update({ communityId: user.communityId, venueId: draft.venueId, patch, actorPersonId });

    return applyOp(draft, 'ms', '', data);
});

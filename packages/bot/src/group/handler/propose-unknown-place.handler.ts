import { isDefined } from '@rnw-community/shared';
import { PlaceService } from '@rondo/assistant';
import { type TelegramUserInterface, VenueService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';

const propose = Effect.fn('Bot.proposeVenue')(function* (
    communityId: string,
    admin: TelegramUserInterface,
    place: { readonly sessionId: string; readonly text: string }
) {
    const { proposeToAdmin } = yield* ApprovalService;
    const places = yield* PlaceService;
    const venueService = yield* VenueService;

    const name = yield* places.extract(place.text);

    if (!isDefined(name)) {
        return;
    }

    const known = yield* venueService.findByName(communityId, name);

    if (isDefined(known)) {
        return;
    }

    yield* proposeToAdmin(communityId, admin, { _tag: 'create_venue', name, sessionId: place.sessionId });
});

export const proposeUnknownPlace = (
    communityId: string,
    admin: TelegramUserInterface,
    place: { readonly sessionId: string; readonly text: string }
) =>
    propose(communityId, admin, place).pipe(
        Effect.tapCause(cause => Effect.logError('assistant_place_failed', failureDetails(cause), { sessionId: place.sessionId })),
        Effect.ignore
    );

import { isDefined } from '@rnw-community/shared';
import { extractPlace } from '@rondo/assistant/extract-place';
import { causeCodes, type TelegramUserInterface, VenueService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { proposeToAdmin } from '../context/propose-to-admin';

const propose = Effect.fn('Bot.proposeVenue')(function* (
    communityId: string,
    admin: TelegramUserInterface,
    place: { readonly sessionId: string; readonly text: string }
) {
    const venueService = yield* VenueService;

    const name = yield* extractPlace(place.text);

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
        Effect.tapCause(cause => Effect.logError('[group] venue not proposed', causeCodes(cause))),
        Effect.ignore
    );

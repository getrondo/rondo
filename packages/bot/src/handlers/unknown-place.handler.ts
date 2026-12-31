import { isDefined } from '@rnw-community/shared';
import { PlaceService } from '@rondo/assistant';
import { causeCodes, type TelegramUserInterface, VenueService } from '@rondo/core';
import { TelegramApiError } from '@rondo/telegram';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { proposeToAdmin } from '../context/propose-to-admin';

const propose = Effect.fn('Bot.proposeVenue')(function* (
    communityId: string,
    admin: TelegramUserInterface,
    place: { readonly sessionId: string; readonly text: string }
) {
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
        Effect.tapCause(cause => {
            const error = Cause.squash(cause);
            return Effect.logError('assistant_place_failed', causeCodes(cause), {
                sessionId: place.sessionId,
                ...(Schema.is(TelegramApiError)(error) ? { isUncertain: error.isUncertain } : {})
            });
        }),
        Effect.ignore
    );

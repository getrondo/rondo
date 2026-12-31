import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';
import type { PollGameType } from '../type/poll-game.type.ts';

const mapUrlOf = (game: PollGameType): string | null =>
    isDefined(game.venueLat) && isDefined(game.venueLng)
        ? `https://www.google.com/maps/search/?api=1&query=${game.venueLat},${game.venueLng}`
        : (game.venueMapUrl ?? null);

export const placeOf = (game: PollGameType): PlaceBlockInterface | null =>
    isNotEmptyString(game.venueName)
        ? { name: game.venueName, address: game.venueAddress ?? null, station: game.venueStation, mapUrl: mapUrlOf(game) }
        : null;

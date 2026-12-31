import { isNotEmptyString } from '@rnw-community/shared';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';
import type { PollRouteInterface } from '../../chat/interface/poll-route.interface.ts';

const routeLabel = '🗺 Маршрут';

export const routeOf = (place: PlaceBlockInterface | null): PollRouteInterface | null =>
    isNotEmptyString(place?.mapUrl) ? { label: routeLabel, url: place.mapUrl } : null;

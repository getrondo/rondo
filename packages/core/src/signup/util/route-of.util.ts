import { isNotEmptyString } from '@rnw-community/shared';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';
import type { PollRouteInterface } from '../../chat/interface/poll-route.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

const routeLabel = { uk: '🗺 Маршрут', en: '🗺 Directions', de: '🗺 Route' };

export const routeOf = (place: PlaceBlockInterface | null, locale: LocaleEnum): PollRouteInterface | null =>
    isNotEmptyString(place?.mapUrl) ? { label: routeLabel[locale], url: place.mapUrl } : null;

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { linked } from './linked.util.ts';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';

export const addressHtml = (place: PlaceBlockInterface | null): string =>
    isDefined(place) && isNotEmptyString(place.address) ? `📍 ${linked(place, place.address)}` : '';

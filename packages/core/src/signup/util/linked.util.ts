import { isNotEmptyString } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';

export const linked = (place: PlaceBlockInterface, text: string): string =>
    isNotEmptyString(place.mapUrl) ? `<a href="${escapeHtml(place.mapUrl)}"><b>${escapeHtml(text)}</b></a>` : `<b>${escapeHtml(text)}</b>`;

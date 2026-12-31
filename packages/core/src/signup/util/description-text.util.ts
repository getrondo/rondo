import { isNotEmptyArray } from '@rnw-community/shared';

import { descriptionLines } from './description-lines.util.ts';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';

export const descriptionText = (place: PlaceBlockInterface | null, question: string): string | null => {
    const lines = descriptionLines(place, question, text => text);

    return isNotEmptyArray(lines) ? lines.join('\n') : null;
};

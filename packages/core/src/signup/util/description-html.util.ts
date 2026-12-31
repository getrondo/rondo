import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { descriptionLines } from './description-lines.util.ts';
import { linked } from './linked.util.ts';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';

export const descriptionHtml = (place: PlaceBlockInterface | null, question: string): string | null => {
    const lines = descriptionLines(place, question, text => (isDefined(place) ? linked(place, text) : text)).map((line, index) =>
        index === 0 ? line : escapeHtml(line)
    );

    return isNotEmptyArray(lines) ? lines.join('\n') : null;
};

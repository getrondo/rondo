import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import type { PlaceBlockInterface } from '../../chat/interface/place-block.interface.ts';

export const descriptionLines = (place: PlaceBlockInterface | null, question: string, render: (text: string) => string): string[] => {
    if (!isDefined(place) || !isNotEmptyString(place.address)) {
        return [];
    }

    const station = isNotEmptyString(place.station) && !question.includes(place.station) ? [`🚇 ${place.station}`] : [];

    return [`📍 ${render(place.address)}`, ...station];
};

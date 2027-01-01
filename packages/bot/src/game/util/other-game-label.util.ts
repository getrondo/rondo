import { isDefined } from '@rnw-community/shared';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';

import { candidatesOf } from './candidates-of.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema, LocaleEnum } from '@rondo/contracts';

export const otherGameLabel = (
    data: NewGameDataInterface,
    draft: typeof DraftSchema.cases.new.Type,
    locale: `${LocaleEnum}`
): { readonly label: string; readonly full: string; readonly cut: boolean } | null => {
    const other = candidatesOf(data).find(candidate => candidate.localDate !== draft.localDate);

    if (!isDefined(other) || draft.manual) {
        return null;
    }

    const day = dayLabel(locale, other.localDate);

    if (other._tag !== 'new') {
        return { label: menuText(locale, 'otherGame', { what: day }), full: day, cut: false };
    }

    const place = data.venues.find(entry => entry.id === other.venueId)?.name ?? '';
    const when = `${day} ${other.localTime} · `;
    const shortPlace = fitLabel(place, buttonWidth - labelWidth(menuText(locale, 'otherGame', { what: when })));

    return { label: menuText(locale, 'otherGame', { what: `${when}${shortPlace}` }), full: `${when}${place}`, cut: shortPlace !== place };
};

import { isDefined } from '@rnw-community/shared';
import { rankVenues } from '@rondo/core';

import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';
import { venueButtons } from '../util/venue-buttons.util.ts';

import type { KeyboardInputInterface } from '../interface/keyboard-input.interface.ts';
import type { RowsType } from '../type/rows.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

const addressLabel = (locale: `${LocaleEnum}`, name: string): string =>
    menuText(locale, 'addAddress', { name: fitLabel(name, buttonWidth - labelWidth(menuText(locale, 'addAddress', { name: '' }))) });

export const placeRows = ({ draft, data, locale, button }: KeyboardInputInterface): RowsType => {
    const localDate = draft.localDate ?? data.today;
    const top = rankVenues(data.history, data.venues, localDate).slice(0, 3);
    const venue = data.venues.find(entry => entry.id === draft.venueId);

    return [
        ...venueButtons(top, draft, button),
        [
            ...(data.venues.length > top.length ? [button(menuText(locale, 'allPlacesButton'), 'vl', '0')] : []),
            button(menuText(locale, 'newPlace'), 'vn')
        ],
        ...(isDefined(venue) && !venue.located ? [[button(addressLabel(locale, venue.name), 'ad')]] : [])
    ];
};

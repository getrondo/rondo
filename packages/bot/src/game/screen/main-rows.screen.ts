import { isDefined } from '@rnw-community/shared';
import { gameRuleText, text as message } from '@rondo/core';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { fieldButtons } from '../../@generic/util/field-buttons.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';
import { candidatesOf } from '../util/candidates-of.util.ts';
import { draftMinimum } from '../util/draft-minimum.util.ts';
import { postLabel } from '../util/post-label.util.ts';
import { venueLabel } from '../util/venue-label.util.ts';

import type { KeyboardInputInterface } from '../interface/keyboard-input.interface.ts';
import type { RowsType } from '../type/rows.type.ts';

const otherRows = ({ draft, data, locale, button }: KeyboardInputInterface): RowsType => {
    const other = candidatesOf(data).find(candidate => candidate.localDate !== draft.localDate);
    if (!isDefined(other) || draft.manual) {
        return [];
    }
    const day = dayLabel(locale, other.localDate);
    const what = other._tag === 'new' ? `${day} ${other.localTime}` : day;
    const label =
        other._tag === 'new' && isDefined(other.venueId) && other.venueId !== draft.venueId
            ? fitLabel(`↔️ ${what} · ${venueLabel(data, other.venueId)}`, buttonWidth)
            : menuText(locale, 'otherGame', { what });
    return [[button(label, 'a', other.localDate.replaceAll('-', ''))]];
};

export const mainRows = ({ draft, data, locale, button }: KeyboardInputInterface): RowsType => {
    const where = data.hasGroup ? [button(menuText(locale, 'where'), 'au')] : [];
    const last = [button(menuText(locale, 'manual'), 'm'), button(menuText(locale, 'home_'), 'x')];
    const first = isDefined(draft.summary) ? [[button(postLabel(draft, data, locale), 'ok')]] : [];

    if (isDefined(draft.sessionId)) {
        return [...first, ...otherRows({ draft, data, locale, button }), ...(data.hasGroup ? [where] : []), last];
    }

    const manualRows = draft.manual ? [[button(menuText(locale, 'save'), 'sv')]] : [];

    return [
        ...first,
        fieldButtons(locale, draft.fields ?? 1, count => button('', 'pf', String(count)).callback_data),
        [button('−1', 'p-'), button(`${message(locale, 'maximumShort')} ${draft.places ?? '♾'}`, 'pz'), button('+1', 'p+')],
        [button('−1', 'i-'), button(`${message(locale, 'minimumShort')} ${draftMinimum(draft, data)}`, 'i'), button('+1', 'i+')],
        [
            button(`🕖 ${draft.localTime ?? '—'}`, 't'),
            button(`📅 ${isDefined(draft.localDate) ? dayLabel(locale, draft.localDate) : '—'}`, 'd')
        ],
        [button(fitLabel(`📍 ${venueLabel(data, draft.venueId)}`, buttonWidth), 'v')],
        ...(isDefined(draft.settings) ? [[button(gameRuleText.label(locale, draft.settings), 'r', '')]] : []),
        [button(menuText(locale, 'note'), 'nt'), ...where],
        ...manualRows,
        ...otherRows({ draft, data, locale, button }),
        last
    ];
};

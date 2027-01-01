import { isDefined } from '@rnw-community/shared';
import { gameRuleText, text as message } from '@rondo/core';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { fieldButtons } from '../../@generic/util/field-buttons.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';
import { candidatesOf } from '../util/candidates-of.util.ts';
import { destinationTitles } from '../util/destination-titles.util.ts';
import { draftMinimum } from '../util/draft-minimum.util.ts';
import { isSelfAudience } from '../util/is-self-audience.util.ts';
import { venueLabel } from '../util/venue-label.util.ts';

import type { KeyboardInputInterface } from '../interface/keyboard-input.interface.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { RowsType } from '../type/rows.type.ts';
import type { DraftSchema, LocaleEnum } from '@rondo/contracts';

const fitted = (locale: LocaleEnum, key: Parameters<typeof menuText>[1], titles: readonly string[]): string => {
    const room = buttonWidth - labelWidth(menuText(locale, key, { where: '' }));

    return menuText(locale, key, { where: fitLabel(quotedTitles(titles, locale), room) });
};

const postLabel = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface, locale: LocaleEnum): string => {
    if (draft.uncertain) {
        return isSelfAudience(draft, data)
            ? menuText(locale, 'retrySendMe')
            : fitted(locale, 'resendTo', destinationTitles(draft, data).slice(0, 1));
    }

    const announce = isDefined(draft.sessionId);

    if (isSelfAudience(draft, data)) {
        return menuText(locale, announce ? 'sendExistingMe' : 'sendMe');
    }

    const titles = destinationTitles(draft, data);

    return titles.length > 1
        ? menuText(locale, announce ? 'postExistingBoth' : 'postBoth')
        : fitted(locale, announce ? 'postExistingTo' : 'postTo', titles);
};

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
        return [...first, ...otherRows({ draft, data, locale, button }), [...where, ...last]];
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

import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { dayChoices, placeSizes, text as message, countOf } from '@rondo/core';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { newGameCallback } from '../../@generic/util/new-game-callback.util.ts';
import { marked } from '../util/marked.util.ts';
import { placesOf } from '../util/places-of.util.ts';
import { timesAhead } from '../util/times-ahead.util.ts';
import { venueButtons } from '../util/venue-buttons.util.ts';
import { venuePage } from '../util/venue-page.util.ts';

import { destinationRows } from './destination-rows.screen.ts';
import { mainRows } from './main-rows.screen.ts';
import { placeRows } from './place-rows.screen.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { KeyboardInputInterface } from '../interface/keyboard-input.interface.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { NewGameButtonType } from '../type/new-game-button.type.ts';
import type { RowsType } from '../type/rows.type.ts';
import type { DraftSchema, LocaleEnum } from '@rondo/contracts';

const newPlaceSizes = [14, 18, 22];

const chunk = (buttons: readonly MenuButtonInterface[], size: number): RowsType =>
    Array.from({ length: Math.ceil(buttons.length / size) }, (_, index) => buttons.slice(index * size, index * size + size));

const dayRows = ({ draft, data, locale, button }: KeyboardInputInterface): RowsType => {
    const withToday = data.nowTime < (draft.localTime ?? '23:00');
    const days = dayChoices(data.history, data.today, { today: false }).toSorted();
    const today = withToday
        ? [
              button(
                  marked(menuText(locale, 'todayLabel', { date: dayLabel(locale, data.today).slice(3) }), draft.localDate === data.today),
                  'ds',
                  data.today.replaceAll('-', '')
              )
          ]
        : [];

    return [
        ...chunk(
            days.map(day => button(marked(dayLabel(locale, day), day === draft.localDate), 'ds', day.replaceAll('-', ''))),
            2
        ),
        ...(isNotEmptyArray(today) ? [today] : [])
    ];
};

const sizeRows = ({ draft, data, locale, button }: KeyboardInputInterface): RowsType => {
    const known = placeSizes(data.history, draft.venueId).slice(0, 4);
    const current = placesOf(draft, data);
    const sizes = [...new Set([...(isDefined(draft.places) ? [draft.places] : []), ...(isNotEmptyArray(known) ? known : newPlaceSizes)])]
        .filter(size => !draft.manual || size !== current)
        .toSorted((left, right) => left - right);
    const step = draft.manual
        ? [[button('−1', 'p-'), button(`${message(locale, 'maximumShort')} ${current}`, 'ps', String(current)), button('+1', 'p+')]]
        : [];

    return [
        ...step,
        ...chunk(
            sizes.map(size => button(marked(`👥 ${size}`, draft.sized && size === draft.places), 'ps', String(size))),
            3
        ),
        [button(marked(menuText(locale, 'noLimit'), draft.sized && !isDefined(draft.places)), 'ps', '0')],
        [1, 2, 3].map(count => button(marked(countOf(locale, 'field', count), draft.fields === count), 'pf', String(count)))
    ];
};

const listRows = ({ draft, data, locale, button }: KeyboardInputInterface): RowsType => {
    switch (draft.view) {
        case 'day': {
            return dayRows({ draft, data, locale, button });
        }
        case 'time': {
            const ahead = timesAhead(draft, data);

            return isNotEmptyArray(ahead)
                ? chunk(
                      ahead.map(time => button(marked(time, time === draft.localTime), 'ts', time.replace(':', ''))),
                      3
                  )
                : [[button(menuText(locale, 'otherDay'), 'd')]];
        }
        case 'place': {
            return placeRows({ draft, data, locale, button });
        }
        case 'venues': {
            const { shown, pages } = venuePage(data.venues, draft.page);

            return [
                ...venueButtons(shown, draft, button),
                ...(isNotEmptyArray(pages) ? [pages.map(entry => button(entry.label, 'vl', String(entry.page)))] : []),
                [button(menuText(locale, 'newPlace'), 'vn')]
            ];
        }
        case 'size': {
            return sizeRows({ draft, data, locale, button });
        }
        case 'dest': {
            return destinationRows({ draft, data, locale, button });
        }
        case 'map':
        case 'address': {
            return [[button(menuText(locale, 'skip'), 'ms')]];
        }
        case 'note': {
            return [[button(menuText(locale, 'noNote'), 'nn')]];
        }
        case 'main':
        case 'venue_name': {
            return [];
        }
        default: {
            return draft.view satisfies never;
        }
    }
};

export const newGameKeyboard = ({
    draft,
    data,
    locale,
    revision
}: {
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly locale: LocaleEnum;
    readonly revision: number;
}): RowsType => {
    const button: NewGameButtonType = (text, op, arg) => ({ text, callback_data: newGameCallback.build(revision, op, arg) });

    if (draft.view === 'main') {
        return mainRows({ draft, data, locale, button });
    }

    const firstManualStep = draft.manual && draft.view === 'day' && !isDefined(draft.restore);

    return [
        ...listRows({ draft, data, locale, button }),
        [button(menuText(locale, firstManualStep ? 'home_' : 'back'), firstManualStep ? 'x' : 'b')]
    ];
};

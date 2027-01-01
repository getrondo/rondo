import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { noticeText } from '../util/notice-text.util.ts';
import { timesAhead } from '../util/times-ahead.util.ts';
import { venueLabel } from '../util/venue-label.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

const prompts: Partial<Record<(typeof DraftSchema.cases.new.Type)['view'], MenuKeyType>> = {
    day: 'pickDay',
    place: 'pickPlace',
    venues: 'allPlaces',
    venue_name: 'newPlaceName',
    time: 'pickTime',
    size: 'pickSize',
    note: 'pickNote',
    dest: 'whereAsk'
};

const selection = (user: MenuUserInterface, draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): string =>
    [
        ...(isDefined(draft.localDate) ? [dayLabel(user.locale, draft.localDate)] : []),
        ...(isDefined(draft.localTime) ? [draft.localTime] : []),
        ...(isDefined(draft.venueId) ? [venueLabel(data, draft.venueId)] : []),
        ...(draft.sized ? [`👥 ${draft.places ?? '♾'}`] : [])
    ].join(' · ');

const isLateToday = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): boolean =>
    draft.view === 'time' && !isNotEmptyArray(timesAhead(draft, data));

export const draftPrompt = (user: MenuUserInterface, draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface) => {
    const prompt = prompts[draft.view];
    const venueName = data.venues.find(entry => entry.id === draft.venueId)?.name ?? '';
    const ask = isDefined(prompt) ? menuText(user.locale, prompt) : menuText(user.locale, 'pin', { name: escapeHtml(venueName) });
    const chosen = selection(user, draft, data);
    const title = isNotEmptyString(chosen)
        ? `${menuText(user.locale, 'newGame')}: ${escapeHtml(chosen)}`
        : menuText(user.locale, 'newGame');
    const notice = noticeText(user, draft.notice);
    const heading = draft.notice === 'tooLittle' ? [] : [title];

    return [...heading, ...(isNotEmptyArray(notice) ? notice : [isLateToday(draft, data) ? menuText(user.locale, 'lateToday') : ask])].join(
        '\n'
    );
};

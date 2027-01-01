import { isDefined } from '@rnw-community/shared';
import { quoted, type PollTextInterface } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { newGameCallback } from '../../@generic/util/new-game-callback.util.ts';
import { rulesScreen } from '../../record/screen/rules.screen.ts';
import { destinationTitles } from '../util/destination-titles.util.ts';
import { isSelfAudience } from '../util/is-self-audience.util.ts';
import { noticeText } from '../util/notice-text.util.ts';
import { pollHtml } from '../util/poll-html.util.ts';

import { draftPrompt } from './draft-prompt.screen.ts';
import { newGameKeyboard } from './new-game-keyboard.screen.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

const draftSummary = ({
    user,
    draft,
    data,
    timeRange,
    poll
}: {
    readonly user: MenuUserInterface;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly timeRange: string;
    readonly poll: PollTextInterface | null;
}) => {
    const duplicate = data.planned.some(game => game.localDate === draft.localDate && game.sessionId !== draft.sessionId);

    const titles = destinationTitles(draft, data);
    const day = isDefined(draft.localDate) ? dayLabel(user.locale, draft.localDate) : '';
    const notice = noticeText(user, draft.notice);
    const changed = draft.notice?.startsWith('✓') === true;
    return [
        ...(changed ? [] : notice),
        ...(isDefined(draft.warning) ? [draft.warning] : []),
        menuText(user.locale, isDefined(draft.sessionId) ? 'ngAnnounce' : 'ngTitle'),
        ...(duplicate ? [menuText(user.locale, 'duplicate', { label: day })] : []),
        ...(titles.length > 1 ? [escapeHtml(titles.map(title => quoted(user.locale, title)).join(', '))] : []),
        ...(isDefined(poll) ? [pollHtml(poll, true)] : []),
        ...(!changed && data.typingHint && !isDefined(draft.sessionId) ? [menuText(user.locale, 'typingHint')] : []),
        menuText(user.locale, isSelfAudience(draft, data) ? 'selfLine' : 'pinList'),
        ...(changed ? notice : []),
        `<b>${day} · ${timeRange}</b>`
    ].join('\n');
};

export const newGameScreen = ({
    user,
    draft,
    data,
    revision,
    preview
}: {
    readonly user: MenuUserInterface;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly revision: number;
    readonly preview: { readonly timeRange: string; readonly poll: PollTextInterface | null } | null;
}) => {
    if (isDefined(draft.rule) && isDefined(draft.settings)) {
        const callback = (key: string, index?: string) => newGameCallback.build(revision, 'r', isDefined(index) ? `${key}.${index}` : key);
        return rulesScreen({
            locale: user.locale,
            when: `${dayLabel(user.locale, draft.localDate ?? user.today)} · ${preview?.timeRange ?? draft.localTime}`,
            rules: draft.settings,
            teamCount: 0,
            fields: draft.fields ?? 1,
            kind: draft.rule,
            notice: draft.notice,
            data: callback,
            back: [{ text: menuText(user.locale, 'back'), callback_data: newGameCallback.build(revision, 'rb') }]
        });
    }
    return {
        text: isDefined(preview) ? draftSummary({ user, draft, data, ...preview }) : draftPrompt(user, draft, data),
        keyboard: newGameKeyboard({ draft, data, locale: user.locale, revision })
    };
};

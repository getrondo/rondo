import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';
import { destinationTitles } from '../util/destination-titles.util.ts';
import { isSelfAudience } from '../util/is-self-audience.util.ts';
import { noticeText } from '../util/notice-text.util.ts';
import { otherGameLabel } from '../util/other-game-label.util.ts';
import { pollHtml } from '../util/poll-html.util.ts';

import { draftPrompt } from './draft-prompt.screen.ts';
import { newGameKeyboard } from './new-game-keyboard.screen.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';
import type { PollTextInterface } from '@rondo/core';

const destinationLine = ({
    user,
    draft,
    data,
    minimum
}: {
    readonly user: MenuUserInterface;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly minimum: number;
}): string =>
    isSelfAudience(draft, data)
        ? menuText(user.locale, 'selfLine')
        : `${menuText(user.locale, 'destLine', { where: escapeHtml(quotedTitles(destinationTitles(draft, data), user.locale)) })}\n${menuText(user.locale, 'closesAfter')}\n${menuText(user.locale, 'listUnderPoll', { count: String(minimum) })}`;

const otherGameLine = (user: MenuUserInterface, draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): string[] => {
    const other = otherGameLabel(data, draft, user.locale);

    return isDefined(other) && other.cut ? [menuText(user.locale, 'otherGameLine', { what: escapeHtml(other.full) })] : [];
};

const lastLines = (user: MenuUserInterface, draft: typeof DraftSchema.cases.new.Type): string[] => {
    const lines = [...noticeText(user, draft.notice), ...(isDefined(draft.warning) ? [draft.warning] : [])];

    return isNotEmptyArray(lines) ? lines : [`<i>${menuText(user.locale, 'nothingSent')}</i>`];
};

const draftSummary = ({
    user,
    draft,
    data,
    minimum,
    poll
}: {
    readonly user: MenuUserInterface;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly minimum: number;
    readonly poll: PollTextInterface | null;
}) => {
    const duplicate = data.planned.some(game => game.localDate === draft.localDate && game.sessionId !== draft.sessionId);

    return [
        menuText(user.locale, isDefined(draft.sessionId) ? 'ngAnnounce' : 'ngTitle'),
        ...(isDefined(poll) ? [pollHtml(poll)] : []),
        destinationLine({ user, draft, data, minimum }),
        ...(duplicate && isDefined(draft.localDate)
            ? [menuText(user.locale, 'duplicate', { label: dayLabel(user.locale, draft.localDate) })]
            : []),
        ...otherGameLine(user, draft, data),
        ...(data.typingHint && !isDefined(draft.sessionId) ? [menuText(user.locale, 'typingHint')] : []),
        ...lastLines(user, draft)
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
    readonly preview: { readonly minimum: number; readonly poll: PollTextInterface | null } | null;
}) => ({
    text: isDefined(preview) ? draftSummary({ user, draft, data, ...preview }) : draftPrompt(user, draft, data),
    keyboard: newGameKeyboard({ draft, data, locale: user.locale, revision })
});

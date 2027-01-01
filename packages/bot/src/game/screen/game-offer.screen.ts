import { isDefined } from '@rnw-community/shared';
import { quoted, type PollTextInterface } from '@rondo/core';

import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { offerCallback } from '../../@generic/util/offer-callback.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';
import { destinationLine } from '../util/destination-line.util.ts';
import { pollHtml } from '../util/poll-html.util.ts';
import { postLabel } from '../util/post-label.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const gameOfferScreen = ({
    user,
    draft,
    data,
    startsAt,
    preview
}: {
    readonly user: MenuUserInterface;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly startsAt: Date;
    readonly preview: { readonly poll: PollTextInterface | null; readonly timeRange: string };
}) => {
    const { locale, communityId } = user;
    const post = postLabel(draft, data, locale);
    const mute = isDefined(user.communityName)
        ? fitLabel(menuText(locale, 'offerMuteGroup', { group: quoted(locale, user.communityName) }), buttonWidth)
        : menuText(locale, 'offerMute');
    const button = (text: string, op: Parameters<typeof offerCallback.build>[2]) => [
        { text, callback_data: offerCallback.build(communityId, startsAt, op) }
    ];
    return {
        text: [
            `<b>${menuText(locale, 'offerHeading')}</b>`,
            ...(isDefined(preview.poll) ? [pollHtml(preview.poll, true)] : []),
            ...destinationLine(draft, data, locale),
            menuText(locale, 'pinList'),
            `<b>${dayLabel(locale, draft.localDate ?? user.today)} · ${preview.timeRange}</b>`
        ].join('\n'),
        keyboard: [button(post, 'ok'), button(menuText(locale, 'edit'), 'edit'), button(mute, 'mute')]
    };
};

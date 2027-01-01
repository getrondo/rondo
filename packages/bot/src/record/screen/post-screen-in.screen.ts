import { type SessionViewInterface, type PostStateType, formatSessionLabel } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { backRow } from '../util/back-row.util.ts';
import { placeOf } from '../util/place-of.util.ts';
import { recordText } from '../util/record-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { PostTargetType } from '../type/post-target.type.ts';

export const postScreenIn = ({
    user,
    game,
    target,
    state
}: {
    readonly user: Pick<MenuUserInterface, 'locale'>;
    readonly game: SessionViewInterface;
    readonly target: PostTargetType;
    readonly state: PostStateType;
}): ScreenInterface => {
    const sessionId = game.id;
    const where = target.title;
    const send = (key: 'postSend' | 'postAgain' | 'postCheck', op: string): MenuButtonInterface[] => [
        {
            text: fitLabel(recordText(user.locale, key, { where }), buttonBudget(1)),
            callback_data: menuCallback.build(op, toShortId(sessionId), placeOf(target))
        }
    ];
    const shown = {
        none: { key: 'postAsk', rows: [send('postSend', 'rs')] },
        busy: { key: 'postBusy', rows: [send('postCheck', 'rp')] },
        sent: { key: 'postSent', rows: [] },
        uncertain: { key: 'postUnknown', rows: [send('postAgain', 'rt')] }
    } as const;

    return {
        text: recordText(user.locale, shown[state].key, {
            where: escapeHtml(where),
            game: escapeHtml(formatSessionLabel(user.locale, game))
        }),
        keyboard: [...shown[state].rows, backRow(user, sessionId)]
    };
};

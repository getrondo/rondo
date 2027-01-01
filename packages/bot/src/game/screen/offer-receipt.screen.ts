import { isDefined } from '@rnw-community/shared';
import { toShortId } from '@rondo/core';

import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { SessionIdType } from '@rondo/contracts';

export const offerReceipt = (user: MenuUserInterface, text: string, sessionId?: SessionIdType): ScreenInterface => {
    const action = isDefined(sessionId)
        ? { text: menuText(user.locale, 'offerManage'), callback_data: menuCallback.build('g', toShortId(sessionId)) }
        : { text: menuText(user.locale, 'offerResume'), callback_data: menuCallback.build('offers', user.communityId) };

    return {
        text,
        keyboard: [[action], [{ text: menuText(user.locale, 'home_'), callback_data: menuCallback.build('h') }]]
    };
};

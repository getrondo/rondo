import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { SessionIdType } from '@rondo/contracts';

export const backRow = (user: Pick<MenuUserInterface, 'locale'>, sessionId: SessionIdType): MenuButtonInterface[] => [
    { text: menuText(user.locale, 'back'), callback_data: menuCallback.build('g', toShortId(sessionId)) },
    { text: menuText(user.locale, 'home_'), callback_data: menuCallback.build('h') }
];

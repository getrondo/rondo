import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { SessionIdType } from '@rondo/contracts';

export const selfReceipt = (
    user: MenuUserInterface,
    receipt: { readonly sessionId: SessionIdType; readonly status: MenuKeyType }
): ScreenInterface => ({
    text: [menuText(user.locale, receipt.status), menuText(user.locale, 'selfHint')].join('\n'),
    keyboard: [
        [
            { text: menuText(user.locale, 'games'), callback_data: menuCallback.build('gl') },
            { text: menuText(user.locale, 'edit'), callback_data: menuCallback.build('g', toShortId(receipt.sessionId)) }
        ]
    ]
});

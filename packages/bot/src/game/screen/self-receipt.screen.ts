import { menuText } from '../../@generic/util/menu-text.util.ts';

import { plainReceipt } from './plain-receipt.screen.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { SessionIdType } from '@rondo/contracts';

export const selfReceipt = (
    user: MenuUserInterface,
    receipt: { readonly sessionId: SessionIdType; readonly status: MenuKeyType }
): ScreenInterface => {
    const screen = plainReceipt(user, receipt.sessionId, receipt.status);
    return { ...screen, text: [screen.text, menuText(user.locale, 'selfHint')].join('\n') };
};

import { quoted } from '@rondo/core';

import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const retryRoom = (user: MenuUserInterface): number =>
    buttonWidth - labelWidth(menuText(user.locale, 'resendTo', { where: quoted(user.locale, '') }));

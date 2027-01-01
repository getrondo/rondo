import { isNotEmptyString } from '@rnw-community/shared';

import { catalogue } from '../../@generic/constant/catalogue.constant.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';

const isMenuKey = (value: string): value is MenuKeyType => Object.hasOwn(catalogue.uk, value);

export const noticeText = (user: MenuUserInterface, notice: string | null): string[] =>
    isNotEmptyString(notice) ? [isMenuKey(notice) ? menuText(user.locale, notice) : notice] : [];

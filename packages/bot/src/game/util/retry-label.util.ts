import { isDefined } from '@rnw-community/shared';
import { quoted } from '@rondo/core';

import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import { retryRoom } from './retry-room.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const retryLabel = (user: MenuUserInterface, title: string | null): string =>
    isDefined(title)
        ? menuText(user.locale, 'retryCard', { where: quoted(user.locale, fitLabel(title, retryRoom(user))) })
        : menuText(user.locale, 'retryCardMe');

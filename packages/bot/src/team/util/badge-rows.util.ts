import { badges, teamName } from '@rondo/core';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const badgeRows = (
    user: MenuUserInterface,
    chosen: string | null | undefined,
    dataOf: (index: number) => string
): MenuButtonInterface[][] =>
    badges.map((badge, index) => [
        {
            text: `${badge.badge} ${teamName(user.locale, badge.badge, index)}${chosen === badge.colour ? ' ✓' : ''}`,
            callback_data: dataOf(index)
        }
    ]);

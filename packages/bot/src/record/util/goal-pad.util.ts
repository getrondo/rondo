import { chunks } from '@rondo/core';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';

export const goalPad = (more: boolean, button: (value: number) => MenuButtonInterface): MenuButtonInterface[][] => {
    const options = Array.from({ length: more ? 10 : 12 }, (_option, index) => button(more ? index + 12 : index));

    return chunks(options, more ? 5 : 6);
};

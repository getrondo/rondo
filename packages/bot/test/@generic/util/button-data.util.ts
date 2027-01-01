import { isDefined } from '@rnw-community/shared';

import type { ShownInterface } from '../interface/shown.interface.ts';

export const buttonData = (shown: ShownInterface, label: string): string => {
    const button =
        shown.buttons.flat().find(entry => entry.text === label) ?? shown.buttons.flat().find(entry => entry.text.includes(label));

    return isDefined(button?.callback_data) ? button.callback_data : 'm:gone';
};

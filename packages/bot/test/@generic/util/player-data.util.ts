import type { ShownInterface } from '../interface/shown.interface.ts';

export const playerData = (shown: ShownInterface, name: string): string =>
    shown.buttons.flat().find(entry => entry.text.replace(/^(?:[▶⭐🔒🧤]+ )+/u, '') === name)?.callback_data ?? 'm:gone';

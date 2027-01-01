import type { ShownInterface } from '../interface/shown.interface.ts';

const titlePattern = /^(?:[🔴🔵🟢🟡⚪🟠] \S+ · \d+|➡️ .+)$/u;

export const titleData = (shown: ShownInterface, index: number): string => {
    const titles = shown.buttons.find(row => row.every(button => titlePattern.test(button.text)));

    return titles?.[index]?.callback_data ?? 'm:gone';
};

import type { ShownInterface } from '../interface/shown.interface.ts';

export const teamLabels = (shown: ShownInterface): string[][] => shown.buttons.map(row => row.map(button => button.text));

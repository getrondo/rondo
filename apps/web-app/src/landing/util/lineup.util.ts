import { MathUtils } from 'three';

import { formation } from '../constant/formation.constant.ts';

// The two playing teams spread out in depth order. The waiting column turns along the touchline.
const shirts = [1, 2, 3, 4, 5, 6, 9, 7, 8, 10, 15, 14, 12, 13, 11];

export function lineup(index: number, progress: number) {
    const number = shirts[index] ?? 16;
    const row = (((number - 1) % 5) - 2) * 1.08;
    const [x, z] = formation[index] ?? formation[0];
    if (index >= 10) {
        const turn = MathUtils.smootherstep(progress, 2.14, 2.65);
        const angle = (turn * Math.PI) / 2;
        return {
            number,
            left: 2.1 * (1 - turn * turn) + x * Math.sin(angle),
            depth: (z + 0.45) * turn + row * Math.cos(angle),
            unfold: MathUtils.smoothstep(progress, 2.65, 2.82)
        };
    }
    const red = index < 5;
    const spread = MathUtils.smoothstep(progress, red ? 2.22 : 2.43, red ? 2.76 : 2.89);
    return {
        number,
        left: MathUtils.lerp(red ? -2.1 : 0, x, spread),
        depth: MathUtils.lerp(row, z, spread),
        unfold: MathUtils.smoothstep(progress, red ? 2.76 : 2.89, red ? 2.92 : 3)
    };
}

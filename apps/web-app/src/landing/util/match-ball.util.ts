import { MathUtils, type Vector3 } from 'three';

import { goalProgress } from '../constant/goal-progress.constant.ts';
// Regenerate the replay and stills and retime the captions when touches change
const touches = [
    [0, 0, 0.215, 0, 0],
    [3.25, 0, 0.215, 0, 0],
    [3.59, 0.8, 0.23, -0.61, 0.1],
    [3.88, -3.665, 0.58, -0.625, 0.35],
    [3.98, -3.665, 0.26, -0.75, 0],
    [4, -3.665, 0.26, -0.75, 0],
    [4.06, -3.57, 0.215, -0.75, 0],
    [4.34, -0.78, 0.24, -1.14, 0.04],
    [4.57, 2.26, 0.24, 0.85, 0.13],
    [4.66, 2.36, 0.215, 0.91, 0],
    [goalProgress, 5.24, 0.51, 0.18, 0.2],
    [4.9, 5.66, 0.49, 0.06, 0],
    [5.06, 5.19, 0.215, -0.12, 0.04],
    [5.46, 5.19, 0.215, -0.12, 0],
    [5.5, 0, 0.215, 0, 0]
] as const;

export function matchBall(position: Vector3, progress: number) {
    let previous: (typeof touches)[number] = touches[0];
    for (const stop of touches) {
        const [time, x, y, z, arc] = stop;
        if (time > previous[0] && progress <= time) {
            const travel = MathUtils.clamp((progress - previous[0]) / (time - previous[0]), 0, 1);
            const drag = time === goalProgress ? 0.27 : 0.14;
            const t = travel + drag * travel * (1 - travel);
            return position.set(
                MathUtils.lerp(previous[1], x, t),
                MathUtils.lerp(previous[2], y, t) + 4 * arc * t * (1 - t),
                MathUtils.lerp(previous[3], z, t)
            );
        }
        previous = stop;
    }
    return position.set(0, 0.215, 0);
}

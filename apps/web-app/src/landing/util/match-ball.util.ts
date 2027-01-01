import { MathUtils, type Vector3 } from 'three';

// Regenerate the replay and stills and retime the captions when touches change
const touches = [
    [0, 0, 0.215, 0, 0],
    [3.25, 0, 0.215, 0, 0],
    [3.59, 0.8, 0.23, -0.61, 0.1],
    [3.94, -4.06, 0.56, -0.65, 0.35],
    [4.06, -4.06, 0.56, -0.65, 0],
    [4.34, -0.78, 0.24, -1.14, 0.46],
    [4.57, 2.26, 0.24, 0.85, 0.13],
    [4.82, 5.03, 0.51, 0.18, 0.2],
    [4.88, 5.38, 0.49, 0.06, 0],
    [5.06, 5.19, 0.215, -0.12, 0.04],
    [5.38, 5.19, 0.215, -0.12, 0],
    [5.7, 0, 0.215, 0, 1.94]
] as const;

export function matchBall(position: Vector3, progress: number) {
    let previous: (typeof touches)[number] = touches[0];
    for (const stop of touches) {
        const [time, x, y, z, arc] = stop;
        if (time > previous[0] && progress <= time) {
            const t = MathUtils.clamp((progress - previous[0]) / (time - previous[0]), 0, 1);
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

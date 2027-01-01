import { MathUtils } from 'three';

import { formation } from '../constant/formation.constant.ts';

const benchX = [0.57, 1.57, 3.57, 2.57, 4.57];
// Run to cover, receive or close down, then clear the lane for the returning ball
const runs = [
    [3.58, 3.99, -0.11, -0.56, 4.12, 4.51],
    [3.64, 3.9, -0.39, -0.36, 4.06, 4.31],
    [0, 1, 0, 0, 2, 3],
    [3.4, 3.8, -3.95, 1.92, 5.24, 5.61],
    [3.25, 4.34, 4.56, -1.14, 5.36, 5.73],
    [4.04, 4.5, -0.8, 0.28, 4.76, 5.24],
    [3.63, 3.97, -0.85, -1.27, 4.18, 4.5],
    [0, 1, 0, 0, 2, 3],
    [4.34, 4.65, 0.89, -0.53, 4.73, 5.13],
    [4.18, 4.54, 0.78, 0.35, 4.88, 5.26]
] as const;
export function playerRoute(index: number, progress: number) {
    const [x, z] = formation[index] ?? formation[0];
    const incoming = index >= 10;
    const [nextX, nextZ] = incoming ? (formation[index - 5] ?? formation[0]) : ([benchX[index - 5] ?? 0, -3.4] as const);
    // Greens clear the far side before Blues run in from the near touchline
    const delay = incoming ? 0.27 : (index % 5) * 0.013;
    const swap = index < 5 ? 0 : MathUtils.smoothstep(progress, 5.25 + delay, 5.69 + delay);
    const waiting = index >= 10 ? 1 - swap : swap;
    const join = index === 1 && progress >= 4.34;
    const [start, stop, dx, dz, retreat, end] = join ? ([4.34, 5.16, 2.61, 2.4, 5.25, 5.58] as const) : (runs[index] ?? runs[2]);
    const run = MathUtils.smoothstep(progress, start, stop) - MathUtils.smoothstep(progress, retreat, end);
    const follow = index === 4 ? MathUtils.smoothstep(progress, 4.66, 4.87) - MathUtils.smoothstep(progress, 5.36, 5.73) : 0;
    const exchange = swap > 0;
    const runSteps = index === 4 ? 12 : Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.39));
    const steps = index === 4 ? runSteps + 1 : runSteps;
    const t = exchange ? swap : (runSteps * run + follow) / steps;
    const bend = incoming ? 1 + 0.1 * (index - 10) : 0.12 * (index - 7);
    const count = exchange ? Math.ceil((Math.hypot(nextX - x, nextZ - z) + 2.8) / 0.39) : steps;
    const point = (fraction: number) => {
        if (exchange) {
            const arc = Math.sin(Math.PI * fraction);
            const bench = incoming ? 1 - fraction : 0;
            return [MathUtils.lerp(x, nextX, fraction) + bend * arc, MathUtils.lerp(z, nextZ, fraction) + 0.45 * bench] as const;
        }
        const travel = (fraction * steps) / runSteps;
        const returnArc = Math.sin(Math.PI * fraction);
        const lane = (join && progress >= 5.25 ? -0.8 : 0) + (index === 4 && progress >= 5.36 ? 0.4 : 0);
        return [x + dx * travel, z + dz * travel + 0.45 * waiting + lane * returnArc] as const;
    };
    const [left, depth] = point(t);
    const phase = count * t;
    const length = exchange ? count : runSteps;
    const active = exchange || Math.hypot(dx, dz) > 0;
    const drive = active ? MathUtils.smoothstep(Math.min(phase, Math.abs(length - phase), count - phase), 0, 0.42) : 0;
    const [ahead, far] = point(t + 0.001);
    const heading = !exchange && progress >= retreat ? Math.atan2(left - ahead, depth - far) : Math.atan2(ahead - left, far - depth);
    return { point, left, depth, phase, count, drive, waiting, heading };
}

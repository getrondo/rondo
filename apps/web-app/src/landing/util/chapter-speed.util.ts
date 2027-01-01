import { smoothstep } from 'three/src/math/MathUtils.js';

import { goalProgress } from '../constant/goal-progress.constant.ts';

// Ease into the substitution, save and shot so a single swipe leaves each action readable
export function chapterSpeed(progress: number) {
    const substitution = smoothstep(progress, 1.09, 1.24) - smoothstep(progress, 1.84, 1.99);
    const match = smoothstep(progress, 3.4, 3.55);
    const counter = smoothstep(progress, 4, 4.15) - smoothstep(progress, 4.2, 4.34);
    const rotation = smoothstep(progress, goalProgress, 5);
    return 1.3 - 0.84 * substitution - 0.98 * match + 0.83 * counter + 0.11 * rotation;
}

import { MathUtils } from 'three';

export function signups(progress: number) {
    return 5 * MathUtils.smoothstep(progress, 0.24, 0.46) + 10 * MathUtils.smoothstep(progress, 0.46, 0.9);
}

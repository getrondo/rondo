import { smoothstep } from 'three/src/math/MathUtils.js';

export function eyeOpening(time: number) {
    const blink = Math.abs(((time + 0.4) % 3.2) - 1.6);
    return 0.08 + 0.92 * smoothstep(blink, 0, 0.105);
}

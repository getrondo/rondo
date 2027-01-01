import { smootherstep } from 'three/src/math/MathUtils.js';

// Safari can travel a quarter of a chapter past a snap point before settling back
export function snapProgress(position: number) {
    const start = Math.floor(position);
    return start + Math.min(1, smootherstep(position - start, 0.1, 0.9));
}

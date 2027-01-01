import { DoubleSide, type Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';

import { goalProgress } from '../constant/goal-progress.constant.ts';

import { matchBall } from './match-ball.util.ts';

// Rebuild a tapered pennant from pitch time so it follows the same arc when scrubbing backwards
export function shotTrail(group: Group) {
    const count = 24;
    const point = new Vector3();
    const bands = [0xff_48_16, 0xff_ce_65, 0xff_48_16].map(color => {
        const ribbon = new Mesh(
            new PlaneGeometry(1, 1, count, 1),
            new MeshBasicMaterial({ color, side: DoubleSide, transparent: true, depthWrite: false })
        );
        ribbon.frustumCulled = false;
        group.add(ribbon);
        return { ribbon, vertices: ribbon.geometry.getAttribute('position') };
    });
    return (progress: number) => {
        const strength =
            MathUtils.smoothstep(progress, 3.59, 3.68) -
            MathUtils.smoothstep(progress, 3.86, 3.94) +
            MathUtils.smoothstep(progress, 4.06, 4.13) -
            MathUtils.smoothstep(progress, goalProgress, 4.96);
        for (const { ribbon, vertices } of bands) {
            ribbon.visible = strength > 0;
            if (ribbon.visible) {
                ribbon.material.opacity = strength * 0.87;
                vertices.needsUpdate = true;
            }
        }
        if (strength <= 0) {
            return;
        }
        const duration = 0.11 + 0.146 * MathUtils.smoothstep(progress, 4.02, 4.57);
        for (let step = 0; step <= count; step += 1) {
            const t = step / count;
            matchBall(point, progress - duration * (1 - t));
            const width = 0.065 * Math.sqrt(t);
            const center = point.y + 0.064 * Math.sin(t * 7 - progress * 28) * (1 - t);
            let y = center - width;
            for (const { vertices } of bands) {
                vertices.setXYZ(step, point.x, y + width * 0.5, point.z);
                vertices.setXYZ(step + count + 1, point.x, y - width * 0.5, point.z);
                y += width;
            }
        }
    };
}

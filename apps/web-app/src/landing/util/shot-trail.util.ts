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
        return ribbon;
    });
    return (progress: number) => {
        const strength =
            MathUtils.smoothstep(progress, 3.59, 3.68) -
            MathUtils.smoothstep(progress, 3.86, 3.94) +
            MathUtils.smoothstep(progress, 4.06, 4.13) -
            MathUtils.smoothstep(progress, goalProgress, 4.96);
        for (const [index, band] of bands.entries()) {
            band.visible = strength > 0;
            if (!band.visible) {
                continue;
            }
            band.material.opacity = strength * 0.87;
            const vertices = band.geometry.getAttribute('position');
            for (let step = 0; step <= count; step += 1) {
                const t = step / count;
                matchBall(point, progress - (0.11 + 0.146 * MathUtils.smoothstep(progress, 4.02, 4.57)) * (1 - t));
                const width = 0.065 * Math.sqrt(t);
                const y = point.y + width * (index - 1) + 0.064 * Math.sin(t * 7 - progress * 28) * (1 - t);
                vertices.setXYZ(step, point.x, y + width * 0.5, point.z);
                vertices.setXYZ(step + count + 1, point.x, y - width * 0.5, point.z);
            }
            vertices.needsUpdate = true;
        }
    };
}

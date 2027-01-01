import { Material, MathUtils, Mesh, type Group, type PerspectiveCamera } from 'three';

export function placePitch(
    {
        camera,
        field,
        phone,
        compact
    }: { readonly compact?: boolean; readonly camera: PerspectiveCamera; readonly field: Group; readonly phone: Group },
    progress: number,
    [x, y]: readonly [number, number]
) {
    const opening = 1 - MathUtils.smootherstep(progress, 0.09, 0.73);
    const next = compact ? 0 : MathUtils.smootherstep(progress, 5.76, 6);
    const intro = 1 - MathUtils.smootherstep(progress, 1.04, 1.51) + next;
    const receipt = MathUtils.smootherstep(progress, 4.89, 5) - MathUtils.smootherstep(progress, 5.12, 5.4);
    const scale = intro + receipt * 0.81 - next * 0.16;
    const opacity = MathUtils.smoothstep(scale, 0.26, 0.63);
    phone.visible = opacity > 0;
    if (phone.visible) {
        const reach = 4;
        const size = (Math.min(1, camera.aspect / 1.28) * reach) / 16.4;
        const clearance = MathUtils.clamp((camera.aspect - 1.28) * 3.6, 0, 1.3);
        // The phone is a camera child. Follow the centre ray of its off-axis projection
        const centre = phone.position.set(0, 0, 0).applyMatrix4(camera.projectionMatrixInverse);
        centre.multiplyScalar(-reach / centre.z);
        const swing = Math.sin(opening * Math.PI);
        centre.x += (-3.05 - 0.42 * next + 0.13 * opening + 0.86 * swing - receipt * clearance + x * 0.18) * size;
        const entrance = 1 - intro - receipt;
        centre.y += entrance * size * 2.55;
        centre.x -= entrance * size * 0.85;
        phone.scale.setScalar(size * scale);
        for (const layer of phone.children) {
            if (layer instanceof Mesh && layer.material instanceof Material) {
                if (layer.material.transparent !== opacity < 1) {
                    layer.material.transparent = opacity < 1;
                    layer.material.needsUpdate = true;
                }
                layer.material.opacity = opacity;
            }
        }
        phone.rotation.set(
            -0.06 + y * 0.09,
            0.19 + x * 0.15 + 0.47 * swing + 0.34 * (1 - scale),
            (0.09 + 0.075 * opening - 0.18 * swing + (1 - scale) * 0.25) * scale
        );
    }
    field.visible = opening < 1;
    field.scale.setScalar((1 - intro * 0.28 + next * 0.058) * (1 - opening));
    field.rotation.y = -opening * 1.45;
    field.position.set(2.42 * intro - next * 0.49 - 5.9 * opening, -0.86 * intro + 1.2 * opening, 0);
}

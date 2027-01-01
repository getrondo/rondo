import { MathUtils, type Group, type PerspectiveCamera } from 'three';

export function placePitch(
    { camera, field, phone }: { readonly camera: PerspectiveCamera; readonly field: Group; readonly phone: Group },
    progress: number,
    [x, y]: readonly [number, number]
) {
    const next = MathUtils.smootherstep(progress, 5.62, 6);
    const intro = 1 - MathUtils.smootherstep(progress, 3, 3.55) + next;
    const receipt = MathUtils.smootherstep(progress, 4.87, 5) - next;
    const scale = intro + receipt * 0.81;
    phone.visible = scale > 0;
    if (phone.visible) {
        const reach = 4;
        const size = (Math.min(1, camera.aspect / 1.28) * reach) / 16.4;
        const clearance = MathUtils.clamp((camera.aspect - 1.2) * 2 + 0.24, 0.2, 1.3);
        // The phone is a camera child. Follow the centre ray of its off-axis projection
        const centre = phone.position.set(0, 0, 0).applyMatrix4(camera.projectionMatrixInverse);
        centre.multiplyScalar(-reach / centre.z);
        centre.x += (-3.05 - receipt * clearance + x * 0.18) * size;
        phone.scale.setScalar(scale * size);
        phone.rotation.set(-0.06 + y * 0.09, 0.19 + x * 0.15, 0.09 * scale);
    }
    field.scale.setScalar(1 - intro * 0.28);
    field.position.set(2.42 * intro, -0.86 * intro, 0);
}

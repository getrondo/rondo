import { MathUtils, Vector3, type PerspectiveCamera } from 'three';

// Stop above the three lists, swing past the touchline, then follow the shot towards the right goal
const target = new Vector3();
const angles = [0.36, 0.12, -0.12, 0.21, 0.56, -0.45, 0.13];
const elevations = [0.59, 0.98, 0.96, 0.68, 0.37, 0.39, 0.79];

export function pitchCamera(camera: PerspectiveCamera, progress: number, [x, y]: readonly [number, number]) {
    const index = Math.min(angles.length - 2, Math.floor(progress));
    const mix = MathUtils.smootherstep(progress - index, 0, 1);
    const angle = MathUtils.lerp(angles[index] ?? 0, angles[index + 1] ?? 0, mix);
    const elevation =
        0.105 * Math.sin(Math.PI * MathUtils.smoothstep(progress, 4.14, 4.91)) +
        MathUtils.lerp(elevations[index] ?? 0.6, elevations[index + 1] ?? 0.6, mix);
    const action = MathUtils.smootherstep(progress, 3.28, 3.94) - MathUtils.smootherstep(progress, 5.06, 5.61);
    const counter = MathUtils.smootherstep(progress, 4.04, 4.83);
    const wide = Math.max(23.1, 29.8 / camera.aspect);
    const close = Math.max(9.4, 12.6 / camera.aspect) + 2.7 * Math.sin(counter * Math.PI);
    const save = MathUtils.smootherstep(progress, 3.55, 3.94) - MathUtils.smootherstep(progress, 4, 4.32);
    const distance = MathUtils.lerp(wide, close + 2.2 * (1 - counter), action) * (1 - 0.34 * save);
    target.set(action * MathUtils.lerp(-2.51, 2.46, counter) - 0.62 * save, 0.58, -0.2 * action - 0.48 * save);
    const shift = 1 - 0.68 * action;
    camera.position.setFromSphericalCoords(distance, Math.PI / 2 - elevation, angle).add(target);
    camera.lookAt(target);
    // Off-axis projection keeps the centre spot still while the posts and lamps move in parallax
    camera.translateX(x * 2.8 * shift);
    camera.translateY(-y * 1.9 * shift);
    const halfHeight = Math.tan((camera.fov * Math.PI) / 360) * distance;
    camera.setViewOffset(
        2 * halfHeight * camera.aspect,
        2 * halfHeight,
        -x * 2.8 * shift,
        -y * 1.9 * shift,
        2 * halfHeight * camera.aspect,
        2 * halfHeight
    );
    return action;
}

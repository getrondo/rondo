import { MathUtils, Vector3, type PerspectiveCamera } from 'three';

// Stop above the three lists, swing past the touchline, then follow the shot towards the right goal
const target = new Vector3(0, 0.58, 0);
const angles = [0.34, -0.1, -0.22, 0.21, 0.59, 0.13];
const elevations = [0.61, 1.03, 0.96, 0.68, 0.49, 0.79];

export function pitchCamera(camera: PerspectiveCamera, progress: number, [x, y]: readonly [number, number]) {
    const index = Math.min(angles.length - 2, Math.floor(progress));
    const mix = MathUtils.smootherstep(progress - index, 0, 1);
    const angle = MathUtils.lerp(angles[index] ?? 0, angles[index + 1] ?? 0, mix);
    const elevation = MathUtils.lerp(elevations[index] ?? 0.6, elevations[index + 1] ?? 0.6, mix);
    const distance = Math.max(23.1, 29.8 / camera.aspect);
    camera.position.setFromSphericalCoords(distance, Math.PI / 2 - elevation, angle).add(target);
    camera.lookAt(target);
    // Off-axis projection keeps the centre spot still while the posts and lamps move in parallax
    camera.translateX(x * 2.8);
    camera.translateY(-y * 1.9);
    const halfHeight = Math.tan((camera.fov * Math.PI) / 360) * distance;
    camera.setViewOffset(
        2 * halfHeight * camera.aspect,
        2 * halfHeight,
        -x * 2.8,
        -y * 1.9,
        2 * halfHeight * camera.aspect,
        2 * halfHeight
    );
}

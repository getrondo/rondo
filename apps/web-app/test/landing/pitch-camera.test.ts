import { expect, it } from '@effect/vitest';
import { Box3, Group, MathUtils, PerspectiveCamera, Texture, Vector3 } from 'three';

import { handset } from '../../src/landing/util/handset.util.ts';
import { matchBall } from '../../src/landing/util/match-ball.util.ts';
import { pitchCamera } from '../../src/landing/util/pitch-camera.util.ts';
import { placePitch } from '../../src/landing/util/place-pitch.util.ts';

const corners = [-1, 1].flatMap(side => [
    new Vector3(side * 5.91, -0.62, 3.71),
    new Vector3(side * 5.91, -0.62, -3.71),
    new Vector3(side * 5, 3.55, -3.3)
]);

function frameEdge(aspect: number) {
    const field = new Group();
    const phone = handset(new Texture());
    const { min, max } = new Box3().setFromObject(phone);
    const handsetCorners = [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z => new Vector3(x, y, z))));
    let edge = 0;
    const camera = new PerspectiveCamera(30, aspect, 0.1, 70);
    camera.add(phone);
    const measure = (group: Group, points: readonly Vector3[], feather = 0) => {
        for (const point of points) {
            const pixel = point.clone().applyMatrix4(group.matrixWorld).project(camera);
            // The CSS fade covers 2% on the left, 10% on the right and 13% vertically in a two-unit frame
            edge = Math.max(edge, -pixel.x + 0.04 * feather, pixel.x + 0.2 * feather, Math.abs(pixel.y) + 0.26 * feather);
        }
    };
    for (let frame = 0; frame <= 120; frame += 1) {
        const progress = frame / 20;
        for (const tilt of [
            [-1, -1],
            [-1, 1],
            [1, -1],
            [1, 1]
        ] as const) {
            const zoom = pitchCamera(camera, progress, tilt);
            placePitch({ camera, field, phone }, progress, tilt);
            camera.updateMatrixWorld();
            field.updateMatrixWorld();
            measure(field, [matchBall(new Vector3(), progress)]);
            if (progress <= 3.28 || progress >= 5.94) {
                measure(field, corners);
            }
            if (phone.visible) {
                measure(phone, handsetCorners, Math.round(32 * MathUtils.smoothstep(zoom, 0, 0.26)) / 32);
            }
        }
    }
    return edge;
}

it('keeps the phone, ball and wide-shot pitch in frame throughout the orbit, even at full tilt', () => {
    const edge = Math.max(...[1.17, 1.2, 1.28, 1.34, 1.7, 2.4].map(frameEdge));
    expect(edge).toBeLessThan(1);
});

it('shows the phone for setup, the goal receipt and rotation but clears the action', () => {
    const camera = new PerspectiveCamera(30, 1.34, 0.1, 70);
    const field = new Group();
    const phone = new Group();
    for (const progress of [0, 3, 5, 5.6, 5.7, 6]) {
        placePitch({ camera, field, phone }, progress, [0, 0]);
        expect(phone.visible).toBe(true);
        expect(phone.scale.x).toBeGreaterThan(0.18);
    }
    for (const progress of [3.55, 4, 4.82, 4.87]) {
        placePitch({ camera, field, phone }, progress, [0, 0]);
        expect(phone.visible).toBe(false);
    }
});

it('shifts the foreground in parallax without moving the orbit target', () => {
    const camera = new PerspectiveCamera(30, 1.34, 0.1, 70);
    const project = (x: number) => {
        pitchCamera(camera, 1, [x, 0]);
        camera.updateMatrixWorld();
        return {
            centre: new Vector3(0, 0.58, 0).project(camera).x,
            rail: new Vector3(-5.91, -0.62, 3.71).project(camera).x
        };
    };
    const left = project(-1);
    const right = project(1);
    expect(left.centre).toBeCloseTo(right.centre, 6);
    expect(Math.abs(left.rail - right.rail)).toBeGreaterThan(0.01);
});

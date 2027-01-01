import { expect, it } from '@effect/vitest';
import { PerspectiveCamera, Vector3 } from 'three';

import { pitchCamera } from '../../src/landing/util/pitch-camera.util.ts';

const corners = [-1, 1].flatMap(side => [
    new Vector3(side * 5.91, -0.62, 3.71),
    new Vector3(side * 5.91, -0.62, -3.71),
    new Vector3(side * 5, 3.55, -3.3)
]);

it('keeps rails and floodlights inside the shot throughout the orbit, even at full tilt', () => {
    let edge = 0;
    for (const aspect of [1.2, 1.34, 1.7, 2.4]) {
        const camera = new PerspectiveCamera(30, aspect, 0.1, 70);
        for (let frame = 0; frame <= 100; frame += 1) {
            for (const tilt of [
                [-1, -1],
                [-1, 1],
                [1, -1],
                [1, 1]
            ] as const) {
                pitchCamera(camera, frame / 20, tilt);
                camera.updateMatrixWorld();
                for (const point of corners) {
                    const pixel = point.clone().project(camera);
                    edge = Math.max(edge, Math.abs(pixel.x), Math.abs(pixel.y));
                }
            }
        }
    }
    expect(edge).toBeLessThan(1);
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

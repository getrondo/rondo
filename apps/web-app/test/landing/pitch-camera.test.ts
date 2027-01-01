import { expect, it } from '@effect/vitest';
import { Box3, Group, MathUtils, PerspectiveCamera, Texture, Vector3 } from 'three';

import { handset } from '../../src/landing/util/handset.util.ts';
import { matchBall } from '../../src/landing/util/match-ball.util.ts';
import { matchChapter } from '../../src/landing/util/match-chapter.util.ts';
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
            // The phone is absent during the wider save mask. Its receipt uses 5%, 10% and 13% fades
            edge = Math.max(edge, -pixel.x + 0.1 * feather, pixel.x + 0.2 * feather, Math.abs(pixel.y) + 0.26 * feather);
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

it('shows the phone for setup, the goal receipt and new match but clears the action and rotation', () => {
    const camera = new PerspectiveCamera(30, 1.34, 0.1, 70);
    const field = new Group();
    const phone = new Group();
    for (const progress of [0, 1, 5, 5.12, 6]) {
        placePitch({ camera, field, phone }, progress, [0, 0]);
        expect(phone.visible).toBe(true);
        expect(phone.scale.x).toBeGreaterThan(0.18);
    }
    const frames = Array.from({ length: 601 }, (_, index) => index / 100);
    const visible = frames.filter(progress => {
        placePitch({ camera, field, phone }, progress, [0, 0]);
        return phone.visible;
    });
    expect([...new Set(visible.map(matchChapter))]).toEqual([0, 1, 5, 6]);
    for (const progress of [4.82, 4.87, 5.4, 5.6, 5.7]) {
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

it('introduces the pitch from the Telegram poll and rewinds to the organizer', () => {
    const camera = new PerspectiveCamera(30, 1.28, 0.1, 70);
    const field = new Group();
    const phone = new Group();
    const scene = { camera, field, phone };
    placePitch(scene, 0, [0, 0]);
    const opening = phone.position.clone();
    expect(field.visible).toBe(false);
    placePitch(scene, 0.57, [0, 0]);
    expect(field.visible).toBe(true);
    expect(phone.position.x).toBeGreaterThan(opening.x);
    const midScale = field.scale.x;
    placePitch(scene, 1, [0, 0]);
    expect(field.scale.x).toBeGreaterThan(midScale);
    expect(field.rotation.y).toBeCloseTo(0);
    placePitch(scene, 0, [0, 0]);
    expect(field.visible).toBe(false);
    expect(phone.position).toEqual(opening);
});

it('keeps the whole field for the next match on portrait phones', () => {
    const camera = new PerspectiveCamera(30, 1.2, 0.1, 70);
    const field = new Group();
    const phone = new Group();
    const scene = { camera, field, phone, compact: true };
    placePitch(scene, 5, [0, 0]);
    expect(phone.visible).toBe(true);
    placePitch(scene, 6, [0, 0]);
    expect(phone.visible).toBe(false);
    expect(field.scale.x).toBe(1);
    expect(field.position.x).toBe(0);
});

it('retires the handset before it becomes a speck above the pitch', () => {
    const camera = new PerspectiveCamera(30, 1.34, 0.1, 70);
    const field = new Group();
    const phone = new Group();
    for (const progress of [1.4, 4.92, 5.34, 5.82]) {
        placePitch({ camera, field, phone }, progress, [0, 0]);
        expect(phone.visible).toBe(false);
    }
});

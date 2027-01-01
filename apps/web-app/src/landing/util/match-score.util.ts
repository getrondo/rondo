import {
    Color,
    Group,
    InstancedMesh,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Object3D,
    PlaneGeometry,
    SphereGeometry,
    Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

import { goalProgress } from '../constant/goal-progress.constant.ts';

import { actorTexture } from './actor-texture.util.ts';
import { matchBall } from './match-ball.util.ts';
import { matchChapter } from './match-chapter.util.ts';
import { shotTrail } from './shot-trail.util.ts';

const leather = () =>
    actorTexture(256, 128, context => {
        // The twelve vertices of an icosahedron mark the centres of the dark panels
        const golden = (1 + Math.sqrt(5)) / 2;
        const axes = [-1, 1].flatMap(x =>
            [-golden, golden].flatMap(y => [new Vector3(0, x, y), new Vector3(x, y, 0), new Vector3(y, 0, x)])
        );
        const direction = new Vector3();
        const pixels = context.createImageData(256, 128);
        for (let row = 0; row < 128; row += 1) {
            for (let column = 0; column < 256; column += 1) {
                direction.setFromSphericalCoords(1, ((row + 0.5) * Math.PI) / 128, ((column - 63.5) * Math.PI) / 128);
                let first = 0;
                let second = 0;
                for (const axis of axes) {
                    const projection = axis.dot(direction);
                    second = Math.max(second, Math.min(first, projection));
                    first = Math.max(first, projection);
                }
                const dark = first - second > 0.405;
                pixels.data.set(dark ? [37, 19, 42, 255] : [255, 246, 216, 255], (row * 256 + column) * 4);
            }
        }
        context.putImageData(pixels, 0, 0);
    });

const scoreFace = (score: number) =>
    new MeshBasicMaterial({
        map: actorTexture(512, 176, context => {
            context.fillStyle = '#211625';
            context.fillRect(0, 0, 512, 176);
            context.fillStyle = '#ffd891';
            context.textAlign = 'center';
            context.font = '900 158px monospace';
            context.shadowColor = '#ff873d';
            context.shadowBlur = 14;
            context.fillText(`${score} : 0`, 256, 142);
        }),
        toneMapped: false
    });

const celebration = () => {
    const count = 50;
    const sparks = new InstancedMesh(new PlaneGeometry(0.125, 0.24), new MeshBasicMaterial({ toneMapped: false }), count);
    sparks.frustumCulled = false;
    const chip = new Object3D();
    for (let index = 0; index < count; index += 1) {
        sparks.setColorAt(index, new Color(index % 3 === 0 ? '#ff7042' : '#ffcc75'));
    }
    const burst = (time: number) => {
        sparks.visible = time > 0 && time < 1;
        if (!sparks.visible) {
            return;
        }
        for (let index = 0; index < count; index += 1) {
            const angle = index * 2.4;
            const spread = time * (1.2 + (index % 7) * 0.28);
            const height = 1.1 + (index % 5) * 0.25;
            chip.position.set(
                4.58 + spread * Math.cos(angle) * 0.52,
                0.36 + (1.94 - 1.72 * time) * time * height,
                spread * Math.sin(angle)
            );
            chip.rotation.set(angle + 6 * time, angle * 2, angle + 8 * time);
            chip.scale.setScalar(Math.sin(Math.PI * time));
            chip.updateMatrix();
            sparks.setMatrixAt(index, chip.matrix);
        }
        sparks.instanceMatrix.needsUpdate = true;
    };
    return { sparks, burst };
};

export const matchScore = () => {
    const group = new Group();
    const radius = 0.215;
    const ball = new Mesh(new SphereGeometry(radius, 32, 20), new MeshStandardMaterial({ map: leather(), roughness: 0.54 }));
    const board = new Mesh(
        new RoundedBoxGeometry(2.84, 1.04, 0.22, 3, 0.094),
        new MeshStandardMaterial({ color: '#e49954', roughness: 0.31, metalness: 0.36 })
    );
    board.position.set(0, 1.34, -3);
    board.rotation.set(-0.41, 0.13, 0, 'YXZ');
    const display = new PlaneGeometry(2.64, 0.87);
    const zero = new Mesh(display, scoreFace(0));
    const one = new Mesh(display, scoreFace(1));
    zero.position.z = 0.112;
    one.position.z = 0.112;
    board.add(zero, one);
    const { sparks, burst } = celebration();
    group.add(board, ball, sparks);
    const trail = shotTrail(group);
    const update = (progress: number) => {
        const finish = MathUtils.clamp((progress - goalProgress) / 0.41, 0, 1);
        matchBall(ball.position, progress);
        ball.rotation.z = -ball.position.x / radius;
        ball.rotation.x = ball.position.z / radius;
        board.visible = progress < 3.64 || progress > goalProgress;
        const goal = MathUtils.smoothstep(progress, 4.5, goalProgress) - MathUtils.smoothstep(progress, 5.37, 5.74);
        const reveal = 1 - MathUtils.smoothstep(progress, 3.44, 3.64) + MathUtils.smoothstep(progress, goalProgress, 4.98);
        board.position.set(
            5.5 * goal - 1.45 * MathUtils.smoothstep(progress, 5.47, 5.8),
            1.34 + 0.08 * goal + 0.92 * MathUtils.smoothstep(progress, 5.25, 5.45),
            -3 + 0.55 * goal
        );
        board.rotation.y = 0.13 - 0.54 * goal;
        board.scale.setScalar((1 - 0.29 * goal) * reveal);
        ball.scale.setScalar(1 - MathUtils.smoothstep(progress, 5.33, 5.46) + MathUtils.smoothstep(progress, 5.5, 5.7));
        const scored = matchChapter(progress) === 5;
        zero.visible = !scored;
        one.visible = scored;
        burst(finish);
        trail(progress);
    };
    return { group, ball, update };
};

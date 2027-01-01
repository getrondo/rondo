import { isDefined } from '@rnw-community/shared';
import {
    CircleGeometry,
    Color,
    CylinderGeometry,
    Float32BufferAttribute,
    Group,
    LatheGeometry,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PlaneGeometry,
    Vector2
} from 'three';

import { actorTexture } from './actor-texture.util.ts';
import { matchScore } from './match-score.util.ts';

const formation = [
    [-2.7, -1.86],
    [-1.28, -0.85],
    [-4.07, 0],
    [-1.14, 1.05],
    [-2.8, 1.95],
    [2.4, -2.16],
    [1.28, -1.1],
    [4.2, -0.35],
    [1.73, 1.14],
    [3.25, 1.95],
    [-1.6, 3.32],
    [-0.8, 3.32],
    [0, 3.32],
    [0.8, 3.32],
    [1.6, 3.32]
] as const;

const pawn = (lacquer: string) => {
    const brass = '#ffc67e';
    const wood = '#37202b';
    const neck = new Color(lacquer).multiplyScalar(0.6);
    // Match the brass inlay and turned profile of docs/brand/pocket-pitch.py
    const profile = [
        [0, 0, wood],
        [0.38, 0, wood],
        [0.414, 0.024, wood],
        [0.42, 0.05, wood],
        [0.423, 0.061, brass],
        [0.422, 0.092, brass],
        [0.414, 0.1, wood],
        [0.372, 0.124, wood],
        [0.401, 0.145, lacquer],
        [0.39, 0.18, lacquer],
        [0.37, 0.199, lacquer],
        [0.3, 0.22, lacquer],
        [0.26, 0.26, lacquer],
        [0.25, 0.275, '#fff3d4'],
        [0.224, 0.315, '#fff3d4'],
        [0.214, 0.33, lacquer],
        [0.2, 0.35, lacquer],
        [0.184, 0.405, neck],
        [0.188, 0.414, brass],
        [0.174, 0.46, brass],
        [0.155, 0.475, neck]
    ] as const;
    const points = profile.map(([radius, height]) => new Vector2(radius, height));
    const paint = profile.map(([, , color]) => new Color(color));
    for (let index = 0; index <= 16; index += 1) {
        const angle = -0.81 + ((Math.PI / 2 + 0.81) * index) / 16;
        points.push(new Vector2(0.238 * Math.cos(angle), 0.657 + 0.238 * Math.sin(angle)));
        paint.push(new Color(lacquer).multiplyScalar(0.84 + 0.22 * Math.sin(angle)));
    }
    const geometry = new LatheGeometry(points, 32);
    const colors = Array.from({ length: 33 }, () => paint.flatMap(color => color.toArray())).flat();
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.08 }));
};

const contact = () => {
    const map = actorTexture(64, 64, context => {
        const shade = context.createRadialGradient(32, 32, 1, 32, 32, 32);
        shade.addColorStop(0, '#170c21ec');
        shade.addColorStop(0.56, '#170c21bf');
        shade.addColorStop(0.78, '#170c2144');
        shade.addColorStop(1, '#170c2100');
        context.fillStyle = shade;
        context.fillRect(0, 0, 64, 64);
    });
    const shadow = new Mesh(new PlaneGeometry(1.33, 1.33), new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    return shadow;
};

const badges = () => {
    const rim = new Mesh(
        new CylinderGeometry(0.46, 0.442, 0.095, 40),
        new MeshStandardMaterial({ color: '#c67d40', roughness: 0.33, metalness: 0.3 })
    );
    const face = new CircleGeometry(0.443, 40);
    return Array.from({ length: formation.length + 1 }, (_, index) => {
        const map = actorTexture(128, 128, context => {
            context.fillStyle = index === formation.length ? '#ffae58' : '#fff1d8';
            context.fillRect(0, 0, 128, 128);
            context.fillStyle = '#211625';
            context.font = '900 84px sans-serif';
            context.textAlign = 'center';
            context.fillText(String(index + 1), 64, 94);
        });
        const badge = rim.clone();
        const label = new Mesh(face, new MeshBasicMaterial({ map, toneMapped: false }));
        label.rotation.x = -Math.PI / 2;
        label.position.y = 0.05;
        badge.rotation.x = 0.46;
        badge.add(label);
        return badge;
    });
};

export const actors = () => {
    const group = new Group();
    const score = matchScore();
    const home = pawn('#fa401e');
    const teams = [home, pawn('#fff0ce'), pawn('#337ceb')];
    const shadow = contact();
    const tokens = badges();
    const bench = shadow.clone();
    const pieces = formation.map(([x, z], index) => {
        const player = (teams[Math.floor(index / 5)] ?? home).clone();
        const shade = shadow.clone();
        group.add(player, shade);
        return { player, shade, x, z };
    });
    group.add(...tokens, score.group, shadow, bench);

    const update = (progress: number) => {
        score.update(progress);
        shadow.position.set(score.ball.position.x, 0.015, score.ball.position.z);
        shadow.scale.setScalar(0.65 - score.ball.position.y * 0.5);
        const queue = MathUtils.smoothstep(progress, 0.04, 0.8) - MathUtils.smoothstep(progress, 2.25, 2.8);
        // Safari can scroll past a snap point by just over a fifth of a chapter before settling
        const exit = MathUtils.smoothstep(progress, 1.25, 1.51);
        const enter = MathUtils.smoothstep(progress, 1.51, 1.8);
        const rotation = MathUtils.smoothstep(progress, 4.25, 4.8);
        const dive = MathUtils.smoothstep(progress, 3.28, 3.66) * (1 - rotation);
        score.ball.visible = queue < 0.38;
        shadow.visible = score.ball.visible;
        const fold = MathUtils.smoothstep(queue, 0.36, 0.86);
        const badgeSize = MathUtils.smoothstep(queue, 0.42, 0.84);
        for (const [index, piece] of pieces.entries()) {
            const { player, shade, x, z } = piece;
            const line = (Math.floor(index / 5) - 1) * 2.1;
            const row = ((index % 5) - 2) * 1.08;
            const [nextX, nextZ] = formation[index >= 10 ? index - 5 : index + 5] ?? [x, z];
            const swap = index < 5 ? 0 : rotation;
            const lift = Math.sin(Math.PI * swap);
            const lateral = MathUtils.lerp(MathUtils.lerp(x, nextX, swap), line, queue) + (index < 10 ? lift : -lift);
            const depth = MathUtils.lerp(MathUtils.lerp(z, nextZ, swap), row, queue) - (index === 7 ? dive * 0.85 : 0);
            player.position.set(lateral, index < 10 ? lift : 0, depth);
            const waiting = index >= 10 ? 1 - swap : swap;
            const scale = (1 - fold) * (1 - 0.32 * waiting);
            player.scale.setScalar(scale);
            const departing = index === 4 ? exit : 0;
            shade.scale.setScalar(Math.max(scale, badgeSize * (1 - departing)));
            player.visible = fold < 1;
            shade.position.set(lateral, 0.015, depth + (progress < 2 ? 1.5 * departing : 0));
        }
        for (const [index, token] of tokens.entries()) {
            const reserve = index === formation.length;
            const slot = reserve ? 4 : index;
            const piece = pieces[slot];
            if (!isDefined(piece)) {
                continue;
            }
            const { x, z } = piece.player.position;
            const waiting = reserve && progress < 1.5;
            const size = waiting ? MathUtils.smoothstep(queue, 0.82, 1) : badgeSize;
            token.visible = size > 0;
            token.scale.setScalar(size);
            token.position.set(x, 0.29 + 0.72 * (1 - size), z);
            if (slot === 4) {
                // Leave the slot empty before the substitute comes in from the left touchline
                if (reserve) {
                    token.position.x -= 1.65 * (1 - enter);
                    token.position.y += 0.32 * Math.sin(enter * Math.PI);
                    bench.position.set(token.position.x, 0.015, z);
                    bench.scale.setScalar(size);
                } else {
                    token.position.z += 1.5 * exit;
                    token.scale.setScalar(size * (1 - exit));
                    token.visible = size > 0 && exit < 1;
                }
            }
        }
    };
    return { group, update };
};

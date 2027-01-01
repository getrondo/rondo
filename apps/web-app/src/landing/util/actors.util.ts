import { isDefined } from '@rnw-community/shared';
import { CircleGeometry, CylinderGeometry, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three';

import { actorTexture } from './actor-texture.util.ts';
import { footballer } from './footballer.util.ts';
import { matchScore } from './match-score.util.ts';

const formation = [
    [-2.96, -2.12],
    [-1.28, -1.24],
    [-4.3, -0.06],
    [-1.14, 0.62],
    [-2.8, 1.95],
    [2.4, -2.16],
    [1.28, -0.51],
    [4.34, -0.94],
    [2.94, -0.85],
    [3.65, 2.45],
    [-1.6, 3.32],
    [-0.8, 3.32],
    [0, 3.32],
    [0.8, 3.32],
    [1.6, 3.32]
] as const;

const contact = () => {
    const map = actorTexture(64, 64, context => {
        const shade = context.createRadialGradient(32, 32, 1, 32, 32, 32);
        shade.addColorStop(0, '#170c21a8');
        shade.addColorStop(0.56, '#170c2175');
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

const kicks = new Map([
    [6, 3.59],
    [1, 4.34],
    [4, 4.57]
]);
const pulse = (progress: number, at: number, duration: number) => 1 - MathUtils.smoothstep(Math.abs(progress - at), 0, duration);

function movement(
    piece: { readonly pose: ReturnType<typeof footballer>['pose']; readonly player: Group },
    index: number,
    progress: number
) {
    const run = index === 4 ? 4.56 * (MathUtils.smoothstep(progress, 3.75, 4.55) - MathUtils.smoothstep(progress, 5.25, 5.9)) : 0;

    const kick = pulse(progress, kicks.get(index) ?? -1, 0.12);
    const save = MathUtils.smoothstep(progress, 3.73, 3.94) - MathUtils.smoothstep(progress, 4.06, 4.29);
    const miss = MathUtils.smoothstep(progress, 4.59, 4.8) - MathUtils.smoothstep(progress, 5.13, 5.4);
    const dive = (index === 2 ? save : 0) + (index === 7 ? miss : 0);
    const stride = Math.sin(run * 5.5) * Math.sin((Math.PI * run) / 4.56);
    const facing = index < 5 ? 1 : -1;
    const match = MathUtils.smoothstep(progress, 2.4, 3);
    piece.player.rotation.y = MathUtils.lerp(0.35 - index * 0.02, facing * (Math.PI / 2 - 0.45 * (1 - Math.max(dive, kick))), match);
    const cheer = MathUtils.smoothstep(progress, 4.82, 4.99) - MathUtils.smoothstep(progress, 5.23, 5.5);
    piece.pose({ stride, kick: kick * 0.7, dive, cheer: index < 5 ? cheer : 0 });
    const follow = MathUtils.smoothstep(progress, 4.57, 4.87) - MathUtils.smoothstep(progress, 5.25, 5.7);
    if (index === 9) {
        return -1.65 * (MathUtils.smoothstep(progress, 4.35, 4.65) - MathUtils.smoothstep(progress, 5.25, 5.65));
    }
    if (index === 5 || index === 8) {
        return (index === 5 ? -1.65 : 0.85) * (MathUtils.smoothstep(progress, 4.04, 4.5) - MathUtils.smoothstep(progress, 5.25, 5.7));
    }
    return run + follow * (index === 4 ? 0.38 : 0);
}

function updateBadges(
    tokens: ReturnType<typeof badges>,
    pieces: readonly { readonly player: Group }[],
    state: { readonly bench: Mesh; readonly progress: number; readonly queue: number; readonly badgeSize: number; readonly exit: number }
) {
    const { bench, progress, queue, badgeSize, exit } = state;
    const enter = MathUtils.smoothstep(progress, 1.51, 1.8);
    bench.visible = badgeSize > 0;
    for (const [index, token] of tokens.entries()) {
        const reserve = index === formation.length;
        const slot = reserve ? 4 : index;
        const piece = pieces[slot];
        if (!isDefined(piece)) {
            continue;
        }
        const { x, z } = piece.player.position;
        const highlight = index === 1 || reserve;
        if (highlight && progress > 3 && progress < 5.6) {
            const start = reserve ? 4.42 : 4;
            const end = reserve ? 5.17 : 4.42;
            const show = MathUtils.smoothstep(progress, start, start + 0.14) - MathUtils.smoothstep(progress, end, end + 0.15);
            token.position.set(x, 1.71, z);
            token.scale.setScalar(0.59 * show);
            token.rotation.x = 1.16;
            token.visible = show > 0;
            continue;
        }
        token.rotation.x = 0.46;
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
}

export const actors = () => {
    const group = new Group();
    const score = matchScore();
    const teams = ['#fa401e', '#fff0ce', '#337ceb'];
    const shadow = contact();
    const tokens = badges();
    const bench = shadow.clone();
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
    const pieces = formation.map(([x, z], index) => {
        const { group: player, pose } = footballer(index, teams[Math.floor(index / 5)] ?? '#fa401e', material);
        player.traverse(part => {
            part.castShadow = true;
        });
        const shade = shadow.clone();
        group.add(player, shade);
        return { player, pose, shade, x, z };
    });
    group.add(...tokens, score.group, shadow, bench);

    const update = (progress: number) => {
        score.update(progress);
        shadow.position.set(score.ball.position.x, 0.015, score.ball.position.z);
        shadow.scale.setScalar(0.65 - score.ball.position.y * 0.5);
        const queue = MathUtils.smoothstep(progress, 0.25, 0.92) - MathUtils.smoothstep(progress, 2.25, 2.8);
        // Safari can scroll past a snap point by just over a fifth of a chapter before settling
        const exit = MathUtils.smoothstep(progress, 1.25, 1.51);

        const change = MathUtils.clamp((progress - 5.25) / 0.69, 0, 1);

        score.ball.visible = queue < 0.38;
        shadow.visible = score.ball.visible;
        const fold = MathUtils.smoothstep(queue, 0.36, 0.86);
        const badgeSize = MathUtils.smoothstep(queue, 0.42, 0.84);
        for (const [index, piece] of pieces.entries()) {
            const { player, shade, x, z } = piece;
            const line = (Math.floor(index / 5) - 1) * 2.1;
            const row = ((index % 5) - 2) * 1.08;
            const [nextX, nextZ] = formation[index >= 10 ? index - 5 : index + 5] ?? [x, z];
            const delay = (index % 5) * 0.05;
            const swap = index < 5 ? 0 : MathUtils.smoothstep(change, delay, delay + 0.8);
            const sidestep = Math.sin(Math.PI * swap);
            const lateral = MathUtils.lerp(MathUtils.lerp(x, nextX, swap), line, queue) + (index < 10 ? sidestep : -sidestep);
            const depth = MathUtils.lerp(MathUtils.lerp(z, nextZ, swap), row, queue);
            const run = movement(piece, index, progress);
            const waiting = index >= 10 ? 1 - swap : swap;
            // The supporting Red moves toward the touchline to leave the passing lane visible
            const support = index === 3 ? pulse(progress, 4.32, 0.3) : 0;
            player.position.set(lateral + run - 0.86 * support, 0, depth - run * 0.25 + 0.45 * waiting * (1 - queue) + 1.4 * support);

            const scale = 1 - 0.22 * waiting;
            player.scale.set(scale, scale * (1 - fold), scale);
            const departing = index === 4 ? exit : 0;
            shade.scale.setScalar(Math.max(scale * (1 - fold), badgeSize * (1 - departing)));
            player.visible = fold < 1;
            shade.position.set(player.position.x, 0.015, player.position.z + (progress < 2 ? 1.5 * departing : 0));
        }
        updateBadges(tokens, pieces, { bench, progress, queue, badgeSize, exit });
    };
    return { group, update };
};

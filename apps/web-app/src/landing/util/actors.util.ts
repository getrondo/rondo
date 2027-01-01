import { isDefined } from '@rnw-community/shared';
import {
    Group,
    InstancedMesh,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Object3D,
    PlaneGeometry,
    RingGeometry
} from 'three';

import { formation } from '../constant/formation.constant.ts';
import { goalProgress } from '../constant/goal-progress.constant.ts';

import { actorTexture } from './actor-texture.util.ts';
import { badges } from './badges.util.ts';
import { footballer } from './footballer.util.ts';
import { lineup } from './lineup.util.ts';
import { matchScore } from './match-score.util.ts';
import { playerRoute } from './player-route.util.ts';
import { signups } from './signups.util.ts';

const substituteArrival = 1.8;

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

const kicks = new Map([
    [6, 3.59],
    [1, 4.34],
    [4, 4.66]
]);
const pulse = (progress: number, at: number, duration: number) => 1 - MathUtils.smoothstep(Math.abs(progress - at), 0, duration);

// Each boot holds a pitch coordinate until toe-off, including when the page is scrubbed backwards
function gait(path: ReturnType<typeof playerRoute>, angle: number, scale: number) {
    const { phase, count, point, left, depth, drive } = path;
    return (side: number) => {
        const offset = side > 0 ? 1 : 0;
        const previous = 2 * Math.floor((phase - offset) / 2) + offset;
        const start = Math.max(0, previous);
        const end = Math.min(count, previous + 2);
        const swing = MathUtils.smoothstep(phase, start + 0.22, end - 0.22);
        const [ax, az] = point(start / count);
        const [bx, bz] = point(end / count);
        const dx = (MathUtils.lerp(ax, bx, swing) - left) / scale;
        const dz = (MathUtils.lerp(az, bz, swing) - depth) / scale;
        const lift = 0.136 * Math.sin(swing * Math.PI) * drive;
        return [dx * Math.cos(angle) - dz * Math.sin(angle), lift, dx * Math.sin(angle) + dz * Math.cos(angle)] as const;
    };
}

function movement(
    piece: { readonly pose: ReturnType<typeof footballer>['pose']; readonly player: Group },
    index: number,
    state: { readonly progress: number; readonly seconds: number; readonly path: ReturnType<typeof playerRoute> }
) {
    const { progress, seconds, path } = state;
    const { drive, waiting, heading, phase } = path;
    const touch = kicks.get(index) ?? -1;
    const kick = 1.05 * pulse(progress, touch + 0.029, 0.12) - 0.81 * pulse(progress, touch - 0.081, 0.11);
    const keeper = [2, 7].includes(index);
    const [spring, save, down, push, stand] =
        index === 2 ? ([3.73, 3.88, 3.98, 4.005, 4.39] as const) : ([4.58, 4.74, 4.93, 4.99, 5.24] as const);
    const takeoff = keeper ? MathUtils.smoothstep(progress, spring, save) : 0;
    const land = keeper ? MathUtils.smoothstep(progress, save, down) : 0;
    const rise = keeper ? MathUtils.smoothstep(progress, push, stand) : 0;
    const dive = takeoff - rise;
    const grounded = land - rise;
    const press = 4 * rise * (1 - rise);
    const release = index === 2 ? pulse(progress, 4.085, 0.085) : 0;
    const rebound = index === 7 ? 0.043 * pulse(progress, 4.965, 0.035) : 0;
    const flight = rebound + 0.16 * Math.sin(Math.PI * takeoff) + 0.014 * (takeoff - land);
    const score = 4.83 + Math.abs(4 - index) * 0.024;
    const cheer = index < 5 ? MathUtils.smoothstep(progress, score, score + 0.12) - MathUtils.smoothstep(progress, 5.31, 5.55) : 0;
    const leap = MathUtils.clamp((progress - score - 0.055) / 0.19, 0, 1);
    const lift = flight + cheer * leap * (1 - leap) * (index === 4 ? 1.16 : 0.69);
    const brace = keeper ? pulse(progress, spring, 0.12) + 0.91 * press : 0;
    const reaction = index < 5 ? pulse(progress, score + 0.024, 0.064) + 0.56 * pulse(progress, score + 0.26, 0.07) : 0;
    const slump = index >= 5 && index < 10 && !keeper ? 0.67 * pulse(progress, 5.04 + (index - 5) * 0.02, 0.21) : 0;
    const block = index === 8 || index === 6 ? pulse(progress, 4.71 + (8 - index) * 0.03, 0.15) : 0;
    const load = Math.max(brace, reaction, slump, block, 0.44 * pulse(progress, touch - 0.066, 0.099));
    const breath = Math.sin(seconds * 3.6 + index * 2.4) * (1 - dive);
    const facing = index < 5 ? 1 : -1;
    const match = MathUtils.smoothstep(progress, 2.4, 3);
    const aim = Math.max(dive, pulse(progress, touch, 0.15));
    const receive = index === 1 ? pulse(progress, 4.09, 0.24) : 0;
    const ready = facing * (1.12 + 0.45 * aim - 0.91 * cheer) - 2.19 * receive;
    const gaze = 0.65 * Math.sin(2.4 * index) - 0.4 * pulse(progress, 3.95, 0.45);
    const base = MathUtils.lerp(0.35 - index * 0.02 + gaze * waiting, ready, match * (1 - waiting));
    const watch = index >= 5 && index < 10 && !keeper;
    const reactionTime = index === 8 ? 4.43 : 4.54 + 0.03 * (index - 5);
    const track = watch
        ? MathUtils.smoothstep(progress, reactionTime, reactionTime + 0.24) - MathUtils.smoothstep(progress, 5.04, 5.26)
        : 0;
    const direction = MathUtils.lerp(heading, 1.2, track);
    const angle = MathUtils.lerp(base, direction, Math.max(drive, track)) + (index === 7 ? 0.62 * dive : 0);
    piece.player.rotation.y = angle;
    const step = gait(path, angle, piece.player.scale.x);
    const turn = drive * Math.cos(phase * Math.PI) * 0.24 + 0.12 * breath * waiting + 0.39 * block;
    piece.pose({ step, drive, kick, dive, grounded, press, release, cheer, lift, breath, load, turn });
}

function updateBadges(
    tokens: ReturnType<typeof badges>,
    pieces: readonly { readonly player: Group; readonly number: number; readonly unfold: number }[],
    state: { readonly bench: Mesh; readonly progress: number; readonly votes: number; readonly exit: number }
) {
    const { bench, progress, votes, exit } = state;
    const enter = MathUtils.smoothstep(progress, 1.51, substituteArrival);
    bench.visible = progress >= 0.91 && progress < substituteArrival;
    for (const [index, token] of tokens.entries()) {
        const reserve = index === formation.length;
        const slot = reserve ? 4 : index;
        const piece = pieces[slot];
        if (!isDefined(piece)) {
            continue;
        }
        const { x, z } = piece.player.position;
        if (reserve && progress >= 2.25) {
            const { unfold } = piece;
            const returnToPitch = MathUtils.smoothstep(progress, 5.75, 5.99);
            const show = 1 - MathUtils.smoothstep(progress, 5.24, 5.34) + returnToPitch;
            const focus = MathUtils.smoothstep(progress, 3.2, 3.57);
            const low = progress >= 3.37 && progress < goalProgress ? 1 : 0;
            const reveal =
                1 -
                MathUtils.smoothstep(progress, 3.28, 3.37) +
                MathUtils.smoothstep(progress, 4.06, 4.2) -
                MathUtils.smoothstep(progress, 4.39, 4.54) +
                MathUtils.smoothstep(progress, goalProgress, 4.95);
            token.position.set(x, 0.29 + 1.42 * unfold + 0.29 * pulse(progress, 4.98, 0.13) - 1.52 * low, z + 0.74 * low);
            token.scale.setScalar((1 - 0.41 * unfold + 0.29 * unfold * (1 - focus + returnToPitch)) * show * reveal);
            token.rotation.x = 0.46 + 0.7 * unfold - 0.47 * low;
            token.visible = show > 0;
            continue;
        }
        if (index === 1 && progress > 3) {
            const show = MathUtils.smoothstep(progress, 3.84, 3.98) - MathUtils.smoothstep(progress, 4.5, 4.58);
            token.position.set(x, 1.59, z);
            token.scale.setScalar(0.52 * show);
            token.rotation.x = 1.16;
            token.visible = show > 0;
            continue;
        }
        const settle = reserve ? MathUtils.smoothstep(progress, 0.91, 1) : MathUtils.clamp(votes - piece.number + 1, 0, 1);
        token.rotation.x = 0.46 + 0.8 * (1 - settle);
        const size = settle * (1 - piece.unfold) * (reserve ? 1 : 1 - 0.32 * MathUtils.smoothstep(progress, 2.12, 2.4));
        token.visible = size > 0;
        token.scale.setScalar(size);
        token.position.set(x, 0.29 + 0.72 * (1 - settle), z);
        if (slot === 4) {
            // Leave the slot empty before the substitute comes in from the left touchline
            if (reserve) {
                token.position.x -= 1.65 * (1 - enter);
                token.position.y += 1.9 * enter * (1 - enter);
                token.rotation.x += 0.48 * Math.sin(enter * Math.PI);
                bench.position.set(token.position.x, 0.015, z);
                bench.scale.setScalar(size);
            } else {
                token.position.z += 1.5 * exit;
                token.rotation.x -= 1.26 * exit;
                token.scale.setScalar(size * (1 - exit));
                token.visible = size > 0 && exit < 1;
            }
        }
    }
}

export const actors = () => {
    const group = new Group();
    const score = matchScore();
    const teams = ['#fa401e', '#25eb81', '#337ceb'];
    const shadow = contact();
    const underlay = shadow.clone();
    underlay.position.set(0, -0.66, 0.36);
    underlay.scale.set(12.4, 8.6, 1);
    group.add(underlay);
    const tokens = badges(formation.length);
    const ring = new Mesh(new RingGeometry(0.43, 0.48, 48), new MeshBasicMaterial({ color: 0xff_b4_56 }));
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);
    const bench = shadow.clone();
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
    const blue = material.clone();
    blue.transparent = true;
    const contacts = new InstancedMesh(shadow.geometry, shadow.material.clone(), formation.length);
    contacts.frustumCulled = false;
    group.add(contacts);
    const shade = new Object3D();
    shade.rotation.copy(shadow.rotation);
    const pieces = formation.map((_, index) => {
        const { group: player, pose } = footballer(index, teams[Math.floor(index / 5)] ?? '#fa401e', index >= 10 ? blue : material);
        player.traverse(part => {
            part.castShadow = true;
        });
        group.add(player);
        return { player, pose, number: lineup(index, 0).number, unfold: 0 };
    });
    group.add(...tokens, score.group, shadow, bench);

    const update = (progress: number, seconds: number) => {
        score.update(progress);
        shadow.position.set(score.ball.position.x, 0.015, score.ball.position.z);
        shadow.scale.setScalar((0.65 - score.ball.position.y * 0.5) * score.ball.scale.x);
        const votes = signups(progress);
        const exit = MathUtils.smoothstep(progress, 1.25, 1.51);
        score.group.visible = progress >= 2.89;
        shadow.visible = score.group.visible;
        const close = MathUtils.smoothstep(progress, 3.4, 3.65) - MathUtils.smoothstep(progress, 5.41, 5.51);
        blue.opacity = 1 - close;
        for (const [index, piece] of pieces.entries()) {
            const { player } = piece;
            const path = playerRoute(index, progress);
            const { waiting } = path;
            const start = progress < 3 ? lineup(index, progress) : path;
            piece.unfold = 'unfold' in start ? start.unfold : 1;
            const fold = 1 - piece.unfold;
            const badgeSize = MathUtils.clamp(votes - piece.number + 1, 0, 1) * fold;
            player.position.set(start.left, 0, start.depth);
            if (index === 4) {
                ring.position.set(player.position.x, 0.022, player.position.z);
                ring.scale.setScalar(1 - fold);
            }
            const scale = 1 - 0.22 * waiting;
            player.scale.set(scale, scale * (1 - fold), scale);
            if (fold < 1) {
                movement(piece, index, { progress, seconds, path });
            }
            const departing = index === 4 && progress < substituteArrival ? exit : 0;
            shade.scale.setScalar(Math.max(scale * (1 - fold), badgeSize * (1 - departing)));
            if (index === 2 || index === 7) {
                shade.scale.y *= 1 + 0.88 * pulse(progress, index === 2 ? 4 : 5, 0.31);
            }
            player.visible = fold < 1 && (index < 10 || close < 1);

            shade.position.set(player.position.x, 0.015, player.position.z + 1.5 * departing);
            shade.updateMatrix();
            contacts.setMatrixAt(index, shade.matrix);
        }
        contacts.count = close < 0.5 ? pieces.length : 10;
        contacts.instanceMatrix.needsUpdate = true;
        updateBadges(tokens, pieces, { bench, progress, votes, exit });
    };
    return { group, update };
};

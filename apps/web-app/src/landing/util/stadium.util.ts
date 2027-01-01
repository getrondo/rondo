import { isArray } from '@rnw-community/shared';
import {
    type BufferGeometry,
    type Vector3Tuple,
    CylinderGeometry,
    Group,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PlaneGeometry,
    Quaternion,
    Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { turf } from './turf.util.ts';

function block(size: Vector3Tuple, centre: Vector3Tuple, bevel: number) {
    return new RoundedBoxGeometry(...size, bevel > 0.06 ? 3 : 1, bevel).translate(...centre);
}

function rail(from: Vector3Tuple, to: Vector3Tuple, radius: number) {
    const start = new Vector3(...from);
    const vector = new Vector3(...to).sub(start);
    const centre = start.addScaledVector(vector, 0.5);
    const length = vector.length();
    const orientation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), vector.normalize());
    return new CylinderGeometry(radius, radius, length, radius < 0.01 ? 4 : 10)
        .toNonIndexed()
        .applyQuaternion(orientation)
        .translate(centre.x, centre.y, centre.z);
}

function goal(group: Group) {
    const frame: BufferGeometry[] = [];
    const net: BufferGeometry[] = [];
    for (const side of [-1, 1]) {
        const front = side * 5;
        const back = side * 5.6;
        for (const post of [-0.95, 0.95]) {
            frame.push(
                rail([front, 0, post], [front, 0.95, post], 0.048),
                rail([back, 0, post], [back, 0.93, post], 0.022),
                rail([front, 0.91, post], [back, 0.91, post], 0.022),
                rail([front, 0.022, post], [back, 0.022, post], 0.022)
            );
            for (let row = 1; row < 8; row += 1) {
                const height = (row * 0.91) / 8;
                net.push(rail([front, height, post], [back, height, post], 0.008));
            }
        }
        frame.push(
            rail([front, 0.91, -0.95], [front, 0.91, 0.95], 0.048),
            rail([back, 0.91, -0.95], [back, 0.91, 0.95], 0.022),
            rail([back, 0.022, -0.95], [back, 0.022, 0.95], 0.022)
        );
        for (let row = 1; row < 8; row += 1) {
            const height = (row * 0.91) / 8;
            net.push(rail([back, height, -0.95], [back, height, 0.95], 0.008));
        }
        for (let column = 1; column < 16; column += 1) {
            const depth = -0.95 + (column * 1.9) / 16;
            net.push(rail([back, 0, depth], [back, 0.91, depth], 0.008), rail([back, 0.91, depth], [front, 0.91, depth], 0.008));
        }
        for (let column = 1; column < 5; column += 1) {
            const x = front + side * column * 0.12;
            net.push(
                rail([x, 0, -0.95], [x, 0.91, -0.95], 0.008),
                rail([x, 0.91, -0.95], [x, 0.91, 0.95], 0.008),
                rail([x, 0, 0.95], [x, 0.91, 0.95], 0.008)
            );
        }
    }
    const netting = mergeGeometries(net);
    const original = netting.getAttribute('position');
    const ripple = original.clone();
    for (let index = 0; index < ripple.count; index += 1) {
        const height = ripple.getY(index);
        const depth = ripple.getZ(index);
        const offset = Math.max(0, 1 - ((height - 0.46) / 0.46) ** 2) * Math.max(0, 1 - depth ** 2);
        if (ripple.getX(index) > 5.57) {
            ripple.setX(index, ripple.getX(index) + 0.35 * offset);
        }
    }
    netting.morphAttributes.position = [ripple];
    const mesh = new Mesh(netting, new MeshBasicMaterial({ color: 0xe7_d2_ab, transparent: true, opacity: 0.73, depthWrite: false }));
    group.add(new Mesh(mergeGeometries(frame), new MeshStandardMaterial({ color: 0xff_f1_d8, roughness: 0.34 })), mesh);
    return mesh;
}

export function stadium() {
    const group = new Group();
    const brass: BufferGeometry[] = [block([11.82, 0.14, 7.42], [0, -0.105, 0], 0.067), block([11.72, 0.11, 7.32], [0, -0.476, 0], 0.05)];
    const steel: BufferGeometry[] = [block([11.68, 0.24, 7.28], [0, -0.5, 0], 0.116), block([11.8, 0.18, 7.4], [0, -0.19, 0], 0.084)];
    const enamel: BufferGeometry[] = [block([11.76, 0.24, 7.36], [0, -0.35, 0], 0.106)];
    for (const side of [-1, 1]) {
        for (const z of [-3.08, 3.08]) {
            const x = side * 5.05;
            brass.push(rail([x, 0, z], [x, 0.63, z], 0.021), rail([x, 0, z], [x, 0.085, z], 0.056));
            enamel.push(block([0.33, 0.19, 0.045], [x + side * 0.165, 0.5, z], 0.018));
        }
    }
    const net = goal(group);
    group.add(
        new Mesh(mergeGeometries(brass), new MeshStandardMaterial({ color: 0xe4_a3_5a, roughness: 0.33, metalness: 0.47 })),
        new Mesh(mergeGeometries(steel), new MeshStandardMaterial({ color: 0x51_36_47, roughness: 0.39, metalness: 0.32 })),
        new Mesh(mergeGeometries(enamel), new MeshStandardMaterial({ color: 0xc6_53_33, roughness: 0.33, metalness: 0.14 })),
        new Mesh(block([11.65, 0.105, 7.25], [0, -0.055, 0], 0.048), new MeshStandardMaterial({ color: 0x15_34_25 })),
        new Mesh(new PlaneGeometry(11.6, 7.2).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: turf(), roughness: 1 }))
    );
    const impact = (progress: number) => {
        if (isArray(net.morphTargetInfluences)) {
            const t = Math.max(0, Math.min(1, (progress - 4.86) / 0.19));
            net.morphTargetInfluences[0] = Math.sin(2 * Math.PI * t) * (1 - t) ** 2 * 1.6;
        }
    };
    return { group, impact };
}

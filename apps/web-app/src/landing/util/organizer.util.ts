import { isArray } from '@rnw-community/shared';
import { Group, Material, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, type PerspectiveCamera } from 'three';

import { organizerExit } from '../constant/organizer-exit.constant.ts';

import { actorTexture } from './actor-texture.util.ts';
import { eyeOpening } from './eye-opening.util.ts';

export function organizer(model: Group, camera: PerspectiveCamera) {
    const group = new Group();
    const shade = actorTexture(256, 64, context => {
        context.scale(4, 1);
        const falloff = context.createRadialGradient(32, 32, 1, 32, 32, 32);
        falloff.addColorStop(0, '#10071ce6');
        falloff.addColorStop(1, '#10071c00');
        context.fillStyle = falloff;
        context.fillRect(0, 0, 64, 64);
    });
    const shadow = new Mesh(new PlaneGeometry(3, 0.42), new MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }));
    shadow.position.set(0, 0.035, -0.05);
    group.add(shadow, model);
    camera.add(group);
    const head = model.getObjectByName('Head');
    const scarf = model.getObjectByName('Scarf');
    // Three waits on one shader program per material. Only the scarf uses morph targets
    if (scarf instanceof Mesh && scarf.material instanceof Material) {
        scarf.material = scarf.material.clone();
    }
    const arm = model.getObjectByName('ArmL');
    const fist = model.getObjectByName('ArmR');
    const eyes = [model.getObjectByName('EyeL'), model.getObjectByName('EyeR')];
    const update = (progress: number, time: number, [x, y]: readonly [number, number]) => {
        const reveal = MathUtils.smootherstep(progress, 0.03, organizerExit);
        group.visible = reveal < 1;
        if (!group.visible) {
            return;
        }
        const reach = 5.3;
        const size = Math.min(1, camera.aspect / 1.28) * 0.705;
        const centre = group.position.set(0, 0, 0).applyMatrix4(camera.projectionMatrixInverse);
        centre.multiplyScalar(-reach / centre.z);
        centre.x += (0.62 + 0.075 * x - 1.94 * reveal) * size;
        centre.y += (-1.68 + y * 0.04 + 1.67 * reveal + 0.32 * Math.sin(reveal * Math.PI)) * size;
        group.scale.setScalar(size * (1 - reveal));
        group.rotation.y = -0.18 + 0.17 * x - 1.48 * reveal;
        const breath = Math.sin(time * 2.6);
        const opening = eyeOpening(time);
        for (const eye of eyes) {
            eye?.scale.setY(opening);
        }
        if (head) {
            head.rotation.set(0.06 * y + breath * 0.035 + 0.25 * reveal, 0.19 * x - 0.18 * reveal, 0.045 * Math.sin(time * 1.7) + 0.05);
        }
        if (scarf) {
            scarf.rotation.x = 0.08 * Math.sin(3 * time) + 0.25 * reveal;
            scarf.rotation.z = breath * 0.035 + 0.32 * reveal;
            if (scarf instanceof Mesh && isArray(scarf.morphTargetInfluences)) {
                scarf.morphTargetInfluences[0] = 0.8 * Math.sin(time * 5);
                scarf.morphTargetInfluences[1] = 0.8 * Math.cos(time * 5);
            }
        }
        if (arm) {
            arm.rotation.z = 0.05 * breath - 0.65 * Math.sin(reveal * Math.PI);
        }
        if (fist) {
            fist.rotation.z = 0.09 * Math.sin(2.6 * time + 1) + 0.38 * reveal;
        }
    };
    return { group, update };
}

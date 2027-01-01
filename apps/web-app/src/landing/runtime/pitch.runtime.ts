import {
    Group,
    MathUtils,
    Texture,
    DirectionalLight,
    HemisphereLight,
    InstancedMesh,
    Mesh,
    PerspectiveCamera,
    Scene,
    WebGLRenderer
} from 'three';

import { goalProgress } from '../constant/goal-progress.constant.ts';
import { actors } from '../util/actors.util.ts';
import { handset } from '../util/handset.util.ts';
import { organizer } from '../util/organizer.util.ts';
import { phoneScreen } from '../util/phone-screen.util.ts';
import { pitchCamera } from '../util/pitch-camera.util.ts';
import { placePitch } from '../util/place-pitch.util.ts';
import { stadium } from '../util/stadium.util.ts';

function isMesh(object: unknown): object is Mesh {
    return object instanceof Mesh;
}

function floodlights(scene: Scene, renderer: WebGLRenderer) {
    const key = new DirectionalLight(0xff_eb_ce, 2.15);
    key.position.set(-4, 7, -5);
    key.castShadow = renderer.shadowMap.enabled;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.015;
    const rim = new DirectionalLight(0xff_ba_70, 2.6);
    rim.position.set(3, 5, 6);
    scene.add(key, rim, new HemisphereLight(0xff_f8_ff, 0x99_75_97, 1.62));

    return { key, rim };
}

export function pitch(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, mascot: HTMLImageElement | null) {
    const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    const scene = new Scene();
    const camera = new PerspectiveCamera(30, 1, 0.1, 70);
    let host: ReturnType<typeof organizer> | null = null;
    const attach = (model: Group) => {
        host = organizer(model, camera);
    };
    const cast = actors();
    const display = phoneScreen(mascot);
    const portrait = window.matchMedia('(max-width: 600px) and (orientation: portrait)');
    const phone = handset(display.texture);
    camera.add(phone);
    const field = new Group();
    const { group: ground, impact } = stadium();
    ground.traverse(part => {
        part.receiveShadow = true;
    });
    field.add(ground, cast.group);
    // On touch devices the contact shadows keep the pieces grounded without a second geometry pass
    renderer.shadowMap.enabled = !window.matchMedia('(pointer: coarse)').matches;
    renderer.shadowMap.autoUpdate = false;
    let lastProgress = -1;
    let feather = -1;
    scene.add(camera, field);
    const { key, rim } = floodlights(scene, renderer);

    function resize() {
        const width = Math.max(canvas.clientWidth, 1);
        const height = Math.max(canvas.clientHeight, 1);
        const scale = Math.min(window.devicePixelRatio, 2, 1550 / width);
        renderer.setSize(Math.round(width * scale), Math.round(height * scale), false);
        camera.aspect = width / height;
    }

    function draw(progress: number, [x, y]: readonly [number, number], time: number) {
        const zoom = pitchCamera(camera, progress, [x, y]);
        rim.intensity = 1.25 + 1.35 * MathUtils.smootherstep(progress, 0, 0.85);
        host?.(progress, time, [x, y]);
        const fade = Math.round(32 * MathUtils.smoothstep(zoom, 0, 0.26));
        if (fade !== feather) {
            feather = fade;
            canvas.style.setProperty('--feather', String(fade / 32));
        }
        // Once players unfold, their breathing changes the pose even at a chapter stop
        if (progress !== lastProgress || progress >= 3) {
            // The goal chapter rests after the scorer has landed and the last streamers have fallen
            const play = progress + 0.24 * (MathUtils.smoothstep(progress, goalProgress, 5) - MathUtils.smoothstep(progress, 5, 5.7));
            cast.update(play, time);
            impact(play);
            renderer.shadowMap.needsUpdate = progress !== lastProgress;
            lastProgress = progress;
        }
        placePitch({ camera, field, phone, compact: portrait.matches }, progress, [x, y]);
        if (phone.visible) {
            display.update(progress);
        }
        renderer.render(scene, camera);
    }

    function dispose() {
        scene.traverse(object => {
            if (object instanceof InstancedMesh) {
                object.dispose();
            }
            if (isMesh(object)) {
                object.geometry.dispose();
                for (const material of [object.material].flat()) {
                    if ('map' in material && material.map instanceof Texture) {
                        material.map.dispose();
                    }
                    material.dispose();
                }
            }
        });
        key.shadow.dispose();
        renderer.dispose();
    }
    return { resize, draw, dispose, attach };
}

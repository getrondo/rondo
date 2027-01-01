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

import { actors } from '../util/actors.util.ts';
import { handset } from '../util/handset.util.ts';
import { phoneScreen } from '../util/phone-screen.util.ts';
import { pitchCamera } from '../util/pitch-camera.util.ts';
import { placePitch } from '../util/place-pitch.util.ts';
import { stadium } from '../util/stadium.util.ts';

function isMesh(object: unknown): object is Mesh {
    return object instanceof Mesh;
}

export function pitch(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, mascot: HTMLImageElement | null) {
    const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    const scene = new Scene();
    const camera = new PerspectiveCamera(30, 1, 0.1, 70);
    const cast = actors();
    const display = phoneScreen(mascot);
    const phone = handset(display.texture);
    camera.add(phone);
    const field = new Group();
    const ground = stadium();
    ground.traverse(part => {
        part.receiveShadow = true;
    });
    field.add(ground, cast.group);
    // On touch devices the contact shadows keep the pieces grounded without a second geometry pass
    renderer.shadowMap.enabled = !window.matchMedia('(pointer: coarse)').matches;
    renderer.shadowMap.autoUpdate = false;
    let lastProgress = -1;
    let feather = -1;
    const key = new DirectionalLight(0xff_eb_ce, 2.15);
    key.position.set(-4, 7, -5);
    key.castShadow = renderer.shadowMap.enabled;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.015;
    const rim = new DirectionalLight(0xff_ba_70, 2.6);
    rim.position.set(3, 5, 6);
    scene.add(camera, field, key, rim, new HemisphereLight(0xff_f8_ff, 0x99_75_97, 1.62));

    function resize() {
        const width = Math.max(canvas.clientWidth, 1);
        const height = Math.max(canvas.clientHeight, 1);
        const scale = Math.min(window.devicePixelRatio, 2, 1550 / width);
        renderer.setSize(Math.round(width * scale), Math.round(height * scale), false);
        camera.aspect = width / height;
    }

    function draw(progress: number, x: number, y: number) {
        const zoom = pitchCamera(camera, progress, [x, y]);
        const fade = Math.round(32 * MathUtils.smoothstep(zoom, 0, 0.26));
        if (fade !== feather) {
            feather = fade;
            canvas.style.setProperty('--feather', String(fade / 32));
        }
        // Tilting moves only the camera and handset
        if (progress !== lastProgress) {
            cast.update(progress);
            renderer.shadowMap.needsUpdate = true;
            lastProgress = progress;
        }
        placePitch({ camera, field, phone }, progress, [x, y]);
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
    return { resize, draw, dispose };
}

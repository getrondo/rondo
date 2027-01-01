import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import {
    Group,
    MathUtils,
    Texture,
    DirectionalLight,
    HemisphereLight,
    InstancedMesh,
    Mesh,
    PerspectiveCamera,
    PlaneGeometry,
    MeshBasicMaterial,
    Scene,
    WebGLRenderer
} from 'three';

import { goalProgress } from '../constant/goal-progress.constant.ts';
import { prepareShaders } from '../task/prepare-shaders.task.ts';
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
    // On touch devices the contact shadows keep the pieces grounded without a second geometry pass
    renderer.shadowMap.enabled = !window.matchMedia('(pointer: coarse)').matches;
    renderer.shadowMap.autoUpdate = false;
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

function phoneLayers(mascot: HTMLImageElement | null) {
    const display = phoneScreen(mascot);
    const phone = handset(display.texture);
    const tally = new Mesh(
        new PlaneGeometry(3.26 * (340 / 390), 7.02 * (140 / 840)),
        new MeshBasicMaterial({ map: display.counts, transparent: true, toneMapped: false })
    );
    tally.position.set(-3.26 / 390, 0, 0.18);
    tally.renderOrder = -1;
    phone.add(tally);
    return { phone, tally, display };
}

function disposeScene(scene: Scene) {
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
}

function resizePitch(renderer: WebGLRenderer, camera: PerspectiveCamera) {
    const canvas = renderer.domElement;
    const width = Math.max(canvas.clientWidth, 1);
    const height = Math.max(canvas.clientHeight, 1);
    const scale = Math.min(window.devicePixelRatio, 2, 1550 / width);
    const pixels = Math.round(width * scale);
    const lines = Math.round(height * scale);
    if (canvas.width !== pixels || canvas.height !== lines) {
        renderer.setSize(pixels, lines, false);
    }
    camera.aspect = width / height;
}

export function pitch(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, mascot: HTMLImageElement | null) {
    const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    const scene = new Scene();
    const camera = new PerspectiveCamera(30, 1, 0.1, 70);
    const compile = (target: Group | Scene = scene) =>
        Effect.tryPromise({
            try: () => renderer.compileAsync(target, camera, scene),
            catch: () => ({ _tag: 'CompileUnavailable' }) as const
        });
    let host: ReturnType<typeof organizer>['update'] | null = null;
    const attach = (model: Group) => {
        const { group, update } = organizer(model, camera);
        // Keep the model in the disposal tree without drawing it while the match continues
        group.visible = false;
        return prepareShaders(compile(group), () => {
            host = update;
        });
    };
    const cast = actors();
    const { phone, tally, display } = phoneLayers(mascot);
    const portrait = window.matchMedia('(max-width: 600px) and (orientation: portrait)');
    camera.add(phone);
    const field = new Group();
    const { group: ground, impact } = stadium();
    ground.traverse(part => {
        part.receiveShadow = true;
    });
    field.add(ground, cast.group);
    let lastProgress = -1;
    let feather = -1;
    scene.add(camera, field);
    const { key, rim } = floodlights(scene, renderer);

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
            tally.visible = display.update(progress);
        }
        // Three.js updates hidden children’s world matrices, so detach the idle squad during the intro
        if (field.visible && !isDefined(field.parent)) {
            scene.add(field);
        } else if (!field.visible && field.parent === scene) {
            scene.remove(field);
        }
        renderer.render(scene, camera);
    }

    function dispose() {
        scene.add(field);
        disposeScene(scene);
        key.shadow.dispose();
        renderer.dispose();
    }
    // A real draw also uploads buffers and textures that compileAsync alone would miss
    function prepare(position: number) {
        renderer.setScissor(0, 0, 1, 1);
        renderer.setScissorTest(true);
        draw(position, [0, 0], 0);
        renderer.setScissorTest(false);
    }
    return { resize: () => resizePitch(renderer, camera), draw, dispose, attach, prepare, compile };
}

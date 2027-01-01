import { Texture, DirectionalLight, HemisphereLight, InstancedMesh, Mesh, PerspectiveCamera, Scene, WebGLRenderer } from 'three';

import { actors } from '../util/actors.util.ts';
import { pitchCamera } from '../util/pitch-camera.util.ts';
import { stadium } from '../util/stadium.util.ts';

function isMesh(object: unknown): object is Mesh {
    return object instanceof Mesh;
}

export function pitch(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
    const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    const scene = new Scene();
    const camera = new PerspectiveCamera(30, 1, 0.1, 70);
    const cast = actors();
    const key = new DirectionalLight(0xff_eb_ce, 2.15);
    key.position.set(-4, 9, 3);
    const rim = new DirectionalLight(0xff_ba_70, 2.6);
    rim.position.set(3, 5, -6);
    scene.add(stadium(), cast.group, key, rim, new HemisphereLight(0xff_f8_ff, 0x99_75_97, 1.62));

    function resize() {
        const width = Math.max(canvas.clientWidth, 1);
        const height = Math.max(canvas.clientHeight, 1);
        const scale = Math.min(window.devicePixelRatio, 2, 1550 / width);
        renderer.setSize(Math.round(width * scale), Math.round(height * scale), false);
        camera.aspect = width / height;
    }

    function draw(progress: number, x: number, y: number) {
        pitchCamera(camera, progress, [x, y]);
        cast.update(progress);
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
        renderer.dispose();
    }
    return { resize, draw, dispose };
}

import { ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Shape, ShapeGeometry, type Texture } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function outline(width: number, height: number, radius: number) {
    const contour = new Shape();
    const x = width / 2 - radius;
    const y = height / 2 - radius;
    const quarter = Math.PI / 2;
    contour.absarc(x, y, radius, 0, quarter, false);
    contour.absarc(-x, y, radius, quarter, Math.PI, false);
    contour.absarc(-x, -y, radius, Math.PI, 3 * quarter, false);
    contour.absarc(x, -y, radius, 3 * quarter, 2 * Math.PI, false);
    contour.closePath();
    return contour;
}

function chassis() {
    // The thin glass and rail need different corner and edge radii
    const rail = new ExtrudeGeometry(outline(3.38, 7.134, 0.51), {
        depth: 0.2,
        curveSegments: 10,
        bevelSize: 0.055,
        bevelThickness: 0.055,
        bevelSegments: 4
    }).translate(0, 0, -0.1);
    const controls = [
        [1.745, 0.81, 0.95],
        [-1.745, 1.94, 0.36],
        [-1.745, 1.11, 0.63],
        [-1.745, 0.31, 0.63]
    ] as const;
    const keys = controls.map(([x, y, height]) => new RoundedBoxGeometry(0.06, height, 0.128, 2, 0.026).translate(x, y, 0));
    const copper = new MeshStandardMaterial({ color: '#f1a86b', roughness: 0.26, metalness: 0.42 });
    const graphite = new MeshStandardMaterial({ color: '#302731', roughness: 0.36, metalness: 0.4 });
    const band = new ExtrudeGeometry(outline(3.496, 7.25, 0.568), {
        depth: 0.158,
        curveSegments: 10,
        bevelEnabled: false
    }).translate(0, 0, -0.079);
    const bezel = new ExtrudeGeometry(outline(3.32, 7.08, 0.48), {
        depth: 0.009,
        curveSegments: 10,
        bevelSize: 0.02,
        bevelThickness: 0.011,
        bevelSegments: 2
    }).translate(0, 0, 0.154);
    const glass = new MeshStandardMaterial({ color: '#0a0a13', roughness: 0.19, metalness: 0.28 });
    return [new Mesh(mergeGeometries([rail, ...keys]), copper), new Mesh(band, graphite), new Mesh(bezel, glass)];
}

export function handset(texture: Texture) {
    const group = new Group();
    const width = 3.26;
    const height = 7.02;
    const display = new ShapeGeometry(outline(width, height, 0.45), 12);
    const uv = display.getAttribute('uv');
    for (let index = 0; index < uv.count; index += 1) {
        uv.setXY(index, 0.5 + uv.getX(index) / width, 0.5 + uv.getY(index) / height);
    }
    const screen = new Mesh(display, new MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true }));
    screen.position.z = 0.179;
    // Draw the glass first during fades so the casing cannot show through it
    screen.renderOrder = -2;
    group.add(...chassis(), screen);
    for (const layer of group.children) {
        if (layer instanceof Mesh && layer.material instanceof MeshStandardMaterial) {
            layer.material.transparent = true;
        }
    }
    return group;
}

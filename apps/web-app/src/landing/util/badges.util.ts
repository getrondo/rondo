import { CircleGeometry, CylinderGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';

import { actorTexture } from './actor-texture.util.ts';
import { lineup } from './lineup.util.ts';

const colors = ['#ff8870', '#65e9a1', '#8dc7ff'];

export const badges = (count: number) => {
    const rim = new Mesh(
        new CylinderGeometry(0.46, 0.442, 0.095, 40),
        new MeshStandardMaterial({ color: '#c67d40', roughness: 0.33, metalness: 0.3 })
    );
    const face = new CircleGeometry(0.443, 40);
    return Array.from({ length: count + 1 }, (_, index) => {
        const { number } = lineup(index, 0);
        const map = actorTexture(128, 128, context => {
            context.fillStyle = colors[Math.floor(index / 5)] ?? '#ffae58';
            context.fillRect(0, 0, 128, 128);
            context.fillStyle = '#211625';
            context.font = '900 84px sans-serif';
            context.textAlign = 'center';
            context.fillText(String(number), 64, 94);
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

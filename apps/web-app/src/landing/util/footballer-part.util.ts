import { Color, Float32BufferAttribute, Mesh, BufferGeometry, type MeshStandardMaterial, type Vector3Tuple } from 'three';

// Each cross-section measures height, half-width, half-depth and the centre's forward and lateral offsets in millimetres
type Section = readonly [number, number, number, number?, number?];

export function footballerPart(material: MeshStandardMaterial) {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const sweep = (paint: string, sections: readonly Section[], sides = 12) => {
        const color = new Color(paint);
        for (const [ring, [height, width, depth, forward = 0, lateral = 0]] of sections.entries()) {
            const start = positions.length / 3;
            for (let step = 0; step < sides; step += 1) {
                const angle = (2 * Math.PI * step) / sides;
                positions.push(lateral + width * Math.sin(angle), height, forward + depth * Math.cos(angle));
                const light = 0.72 + (0.28 * ring) / (sections.length - 1);
                colors.push(color.r * light, color.g * light, color.b * light);
                if (ring > 0) {
                    const a = start + step;
                    const b = start + ((step + 1) % sides);
                    indices.push(a - sides, b - sides, a, b - sides, b, a);
                }
            }
        }
    };
    const oval = (paint: string, [x, y, z]: Vector3Tuple, [width, height, depth]: Vector3Tuple) => {
        sweep(
            paint,
            Array.from({ length: 7 }, (_, ring): Section => {
                const angle = ((ring - 3) * Math.PI) / 6;
                return [y + height * Math.sin(angle), width * Math.cos(angle), depth * Math.cos(angle), z, x];
            }),
            9
        );
    };
    const finish = () => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
        geometry.setIndex(indices);
        geometry.scale(0.001, 0.001, 0.001);
        geometry.computeVertexNormals();
        return new Mesh(geometry, material);
    };
    return { sweep, oval, finish };
}

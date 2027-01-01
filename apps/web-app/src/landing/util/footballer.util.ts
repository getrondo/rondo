import { Group, type MeshStandardMaterial } from 'three';

import { footballerPart } from './footballer-part.util.ts';

const ink = '#261829';
const chalk = '#fff2d6';
const sun = '#ffc04f';
const complexions = ['#d68756', '#f7be8c', '#9c5435', '#efa36b', '#a76240'];
const hairColors = ['#3b2227', '#cd713a', '#271c26', '#66311f', '#321c22'];

interface Uniform {
    readonly material: MeshStandardMaterial;
    readonly skin: string;
    readonly kit: string;
    readonly trim: string;
    readonly keeper: boolean;
}

function portrait(part: ReturnType<typeof footballerPart>, skin: string, index: number) {
    const { sweep, oval } = part;
    const hair = hairColors[(index * 3) % hairColors.length] ?? ink;
    sweep(
        skin,
        [
            [395, 0, 0, 65],
            [401, 75, 92, 63],
            [430, 141, 147, 53],
            [477, 190, 182, 38],
            [537, 215, 200, 30],
            [611, 219, 206, 26],
            [686, 199, 191, 24],
            [742, 142, 147, 16],
            [770, 0, 0, 15]
        ],
        22
    );
    for (const side of [-1, 1]) {
        oval(skin, [side * 210, 530, 21], [35, 44, 36]);
        oval(ink, [side * 87, 552, 210], [23, 36, 16]);
        oval(chalk, [side * 87 - 5, 565, 224], [7, 9, 4]);
        sweep(
            hair,
            [
                [603, 2, 4, 220, side * 56],
                [612, 23, 9, 216, side * 76],
                [625, 28, 12, 202, side * 103],
                [630, 0, 0, 199, side * 112]
            ],
            8
        );
    }
    oval(skin, [0, 508, 224], [25, 18, 19]);
    oval(ink, [0, 470, 218], [38, 12, 7]);

    // The undercut follows the back of the skull, leaving a clear brow in profile
    sweep(
        hair,
        [
            [449, 0, 0, -117],
            [485, 134, 70, -112],
            [558, 206, 124, -78],
            [635, 229, 174, -37],
            [674, 234, 224, 18],
            [740, 210, 196, 16],
            [790, 131, 135, 14],
            [810, 0, 0]
        ],
        20
    );
    const parting = index % 2 === 0 ? 1 : -1;
    if (index % 3 === 0) {
        for (let lock = 0; lock < 8; lock += 1) {
            const angle = (lock * Math.PI) / 4;
            oval(hair, [Math.sin(angle) * 157, 714 + 14 * Math.sin(3 * angle), 18 + Math.cos(angle) * 153], [88, 98, 89]);
        }
    } else {
        for (const offset of [-1, 0, 1]) {
            const x = offset * parting;
            sweep(hair, [
                [637, 0, 0, 193, x * 124],
                [674, 59, 49, 176, x * 113],
                [739, 88, 89, 143, x * 106],
                [792, 75, 83, 106, x * 103 + parting * 35],
                [828 - 12 * offset, 0, 0, 73, x * 97 + parting * 83]
            ]);
        }
    }
}

function jersey({ material, skin, kit, trim }: Uniform, index: number) {
    const part = footballerPart(material);
    const { sweep, oval } = part;
    sweep(ink, [
        [-69, 0, 0],
        [-48, 161, 114],
        [14, 182, 130],
        [93, 161, 119],
        [99, 0, 0]
    ]);
    sweep(kit, [
        [48, 0, 0],
        [52, 164, 120],
        [72, 179, 134],
        [132, 170, 127, 6],
        [242, 197, 149, 12],
        [296, 196, 136, 8],
        [327, 159, 119, 3],
        [360, 82, 86],
        [360, 0, 0]
    ]);
    sweep(trim, [
        [315, 0, 0],
        [331, 122, 114, 7],
        [359, 102, 101, 5],
        [369, 0, 0]
    ]);
    oval(trim, [80, 238, 147], [36, 37, 12]);
    oval(kit, [80, 239, 157], [17, 18, 5]);
    oval(skin, [0, 379, 17], [86, 90, 83]);
    portrait(part, skin, index);
    return part.finish();
}

function sleeve({ material, skin, kit, trim, keeper }: Uniform, side: number) {
    const { sweep, oval, finish } = footballerPart(material);
    sweep(kit, [
        [-118, 0, 0],
        [-111, 81, 85],
        [-31, 86, 92],
        [19, 76, 80],
        [52, 51, 56],
        [68, 0, 0]
    ]);
    sweep(trim, [
        [-126, 0, 0],
        [-125, 80, 83],
        [-106, 83, 87],
        [-105, 0, 0]
    ]);
    sweep(keeper ? ink : skin, [
        [-303, 0, 0, 107],
        [-281, 49, 52, 105],
        [-212, 65, 78, 42],
        [-177, 69, 76, 5],
        [-102, 70, 71],
        [-92, 0, 0]
    ]);
    if (keeper) {
        oval(sun, [0, -290, 109], [85, 67, 87]);
        oval(chalk, [0, -369, 139], [100, 117, 81]);
        oval(chalk, [-side * 78, -340, 183], [47, 66, 45]);
    } else {
        oval(skin, [0, -288, 129], [67, 67, 70]);
        oval(skin, [-side * 35, -260, 171], [33, 35, 32]);
    }
    const arm = finish();
    arm.position.set(side * 0.194, 0.276, 0);
    return arm;
}

function leg({ material, kit, skin, trim }: Uniform, side: number) {
    const upper = footballerPart(material);
    upper.sweep(ink, [
        [-136, 0, 0],
        [-132, 91, 101],
        [-52, 99, 114],
        [24, 93, 106],
        [71, 0, 0]
    ]);
    upper.sweep(kit, [
        [-139, 0, 0],
        [-138, 91, 101],
        [-119, 94, 105],
        [-118, 0, 0]
    ]);
    upper.oval(skin, [0, -164, 4], [78, 99, 81]);
    const thigh = upper.finish();
    thigh.position.x = side * 0.104;
    const lower = footballerPart(material);
    lower.sweep(kit, [
        [-205, 0, 0],
        [-195, 53, 56],
        [-99, 68, 73, -8],
        [-35, 74, 77],
        [-27, 0, 0]
    ]);
    lower.sweep(trim, [
        [-66, 0, 0],
        [-65, 74, 80, -2],
        [-44, 77, 80],
        [-43, 0, 0]
    ]);
    lower.sweep(ink, [
        [-254, 0, 0, 47],
        [-251, 85, 145, 52],
        [-232, 92, 151, 53],
        [-202, 91, 146, 52],
        [-178, 80, 116, 22],
        [-143, 67, 77],
        [-142, 0, 0]
    ]);
    lower.sweep(sun, [
        [-268, 0, 0, 52],
        [-266, 76, 137, 52],
        [-253, 90, 149, 53],
        [-247, 87, 146, 53],
        [-245, 0, 0, 52]
    ]);
    const shin = lower.finish();
    shin.position.y = -0.202;
    thigh.add(shin);
    return { thigh, shin };
}

export function footballer(index: number, kit: string, material: MeshStandardMaterial) {
    const group = new Group();
    const hips = new Group();
    const keeper = index % 5 === 2;
    const skin = complexions[(index + Math.floor(index / 5)) % complexions.length] ?? '#ce8054';
    const trim = index >= 5 && index < 10 ? '#55324d' : chalk;
    const uniform = { material, skin, kit, trim, keeper };
    const body = jersey(uniform, index);
    const limbs = [-1, 1].map(side => {
        const arm = sleeve(uniform, side);
        body.add(arm);
        const { thigh, shin } = leg(uniform, side);
        hips.add(thigh);
        return { side, arm, thigh, shin };
    });
    hips.add(body);
    group.add(hips);
    const pose = ({
        stride,
        kick,
        dive,
        cheer
    }: {
        readonly stride: number;
        readonly kick: number;
        readonly dive: number;
        readonly cheer: number;
    }) => {
        const lean = 0.09 + Math.abs(stride) * 0.14 - kick * 0.21;
        body.rotation.set(lean, stride * 0.19 - kick * 0.32, kick * 0.16);
        hips.rotation.z = -1.32 * dive;
        let support = 0;
        for (const { side, arm, thigh, shin } of limbs) {
            const swing = stride * side * (1 - kick);
            const strike = side < 0 ? kick : 0;
            const thighAngle = 0.51 * swing - 1.17 * strike;
            const knee = 0.52 * Math.max(swing, 0) + 0.12 * strike;
            thigh.rotation.x = thighAngle;
            shin.rotation.x = knee;
            const shinAngle = thighAngle + knee;
            // Keep the planted sole on the turf from heel strike through toe-off
            const sole = 0.266 * Math.cos(shinAngle) + 0.137 * Math.abs(Math.sin(shinAngle)) + 0.052 * Math.sin(shinAngle);
            support = Math.max(support, Math.cos(thighAngle) * 0.202 + sole);
            arm.rotation.x = -0.51 * swing - 0.22 * kick * side + 0.08 * dive;
            arm.rotation.z = side * (0.32 + (keeper ? 0.41 : 0) + 0.77 * kick + 2.15 * cheer + (keeper ? 2.12 : 2.53) * dive);
        }
        hips.position.y = support + 0.16 * Math.sin(dive * Math.PI) - 0.03 * dive;
    };
    pose({ stride: 0, kick: 0, dive: 0, cheer: 0 });
    return { group, pose };
}

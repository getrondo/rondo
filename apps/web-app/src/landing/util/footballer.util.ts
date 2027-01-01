import { Group, MathUtils, type MeshStandardMaterial } from 'three';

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
    if (index === 4 || index === 1) {
        for (let tuft = -3; tuft <= 3; tuft += 1) {
            oval(ink, [tuft * 14, 462 + tuft * tuft * 2.4, 217], [12, 10, 8]);
        }
    } else {
        oval(ink, [0, 470, 218], [38, 12, 7]);
    }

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
    if (trim === sun) {
        sweep(sun, [
            [-101, 0, 0],
            [-99, 86, 90],
            [-39, 90, 96],
            [-37, 0, 0]
        ]);
    }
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
    const shoe = footballerPart(material);
    shoe.sweep(ink, [
        [-254, 0, 0, 47],
        [-251, 85, 145, 52],
        [-232, 92, 151, 53],
        [-202, 91, 146, 52],
        [-178, 80, 116, 22],
        [-143, 67, 77],
        [-142, 0, 0]
    ]);
    shoe.sweep(sun, [
        [-268, 0, 0, 52],
        [-266, 76, 137, 52],
        [-253, 90, 149, 53],
        [-247, 87, 146, 53],
        [-245, 0, 0, 52]
    ]);
    const shin = lower.finish();
    const boot = shoe.finish();
    boot.geometry.translate(0, 0.18, 0);
    boot.position.y = -0.18;
    shin.position.y = -0.202;
    thigh.add(shin);
    shin.add(boot);
    return { thigh, shin, boot };
}

interface Pose {
    readonly step: (side: number) => readonly [number, number, number];
    readonly drive: number;
    readonly kick: number;
    readonly dive: number;
    readonly grounded: number;
    readonly press: number;
    readonly release: number;
    readonly cheer: number;
    readonly lift: number;
    readonly breath: number;
    readonly load: number;
    readonly turn: number;
}

// Solve the two bone chain from the planted ankle and counter-rotate the studs onto the grass
function plant({ thigh, shin, boot }: ReturnType<typeof leg>, [x, y, z]: readonly [number, number, number], kick: number) {
    const down = Math.hypot(y, x);
    const bend = Math.acos(MathUtils.clamp((down * down + z * z - 0.202 ** 2 - 0.18 ** 2) / (2 * 0.202 * 0.18), -1, 1));
    const thighAngle = -Math.atan2(z, down) - Math.atan2(0.18 * Math.sin(bend), 0.202 + 0.18 * Math.cos(bend));
    thigh.rotation.set(thighAngle - 0.99 * kick, 0, Math.atan2(x, y), 'ZXY');
    shin.rotation.x = bend * (1 - Math.abs(kick)) - Math.min(0, kick);
    boot.rotation.set(-thighAngle - bend + 0.85 * Math.abs(kick), 0, -thigh.rotation.z, 'XYZ');
}

export function footballer(index: number, kit: string, material: MeshStandardMaterial) {
    const group = new Group();
    const hips = new Group();
    const keeper = index % 5 === 2;
    const skin = complexions[(index + Math.floor(index / 5)) % complexions.length] ?? '#ce8054';
    const accent = index === 4 ? sun : chalk;
    const trim = index >= 5 && index < 10 ? '#55324d' : accent;
    const uniform = { material, skin, kit, trim, keeper };
    const body = jersey(uniform, index);
    const limbs = [-1, 1].map(side => {
        const arm = sleeve(uniform, side);
        body.add(arm);
        const limb = leg(uniform, side);
        hips.add(limb.thigh);
        return { side, arm, ...limb };
    });
    hips.add(body);
    group.add(hips);
    const pose = ({ step, drive, kick, dive, grounded, press, release, cheer, lift, breath, load, turn }: Pose) => {
        const height = 0.451 - 0.057 * drive - 0.099 * load + 0.009 * breath;
        const tilt = 0.07 + 0.21 * drive + 0.37 * load - 0.21 * kick - 0.15 * cheer;
        body.rotation.set(tilt, turn - kick * 0.42, kick * 0.18 + 0.036 * breath + 0.12 * grounded);
        hips.rotation.z = -1.32 * dive - (Math.PI / 2 - 1.32) * grounded;
        hips.position.x = 0.12 * dive + 0.11 * grounded;
        hips.position.z = 0.17 * release;
        const support = height * Math.cos(hips.rotation.z) - 0.19 * Math.sin(hips.rotation.z);
        hips.position.y = Math.max(support, MathUtils.lerp(height, 0.196, grounded)) + lift;
        for (const limb of limbs) {
            const { arm, side } = limb;
            const [x, up, z] = step(side);
            const strike = side < 0 ? kick : 0;
            plant(limb, [x, height - 0.088 - up - (side < 0 ? 0.12 : 0) * grounded - lift * (side < 0 ? 0.54 : 0.17), z], strike);
            const sweep = keeper ? 0.65 + load * 0.44 : 0.31;
            const reach = index === 7 && side < 0 ? 1.04 * (dive - grounded) : 0;
            const swing = 3.7 * z - 0.32 * kick * side - 0.15 * load + 0.08 * breath;
            arm.rotation.x = MathUtils.lerp(swing, -1.77 - reach, dive) + 0.23 * press + (side < 0 ? 0.51 : -0.64) * release;
            const spread = sweep + 0.77 * Math.abs(kick) + (2.04 + 0.08 * side) * cheer;
            arm.rotation.z = side * MathUtils.lerp(spread, -0.21, dive) - 0.13 * press + 0.64 * release;
        }
    };
    return { group, pose };
}

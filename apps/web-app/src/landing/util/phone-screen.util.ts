import { MathUtils } from 'three';

import { actorTexture } from './actor-texture.util.ts';
import { matchChapter } from './match-chapter.util.ts';

const ink = '#f9fbff';
const blue = '#55c2ff';
const accent = '#ffb46b';
const panel = '#23374c';
const teams = [
    ['Червоні', '#fe6245'],
    ['Білі', '#fff1d8'],
    ['Сині', '#3b95ff']
] as const;

function fill(context: CanvasRenderingContext2D, box: readonly [number, number, number, number, number], color: string) {
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(...box);
    context.fill();
}

function label(
    context: CanvasRenderingContext2D,
    text: string,
    [x, y, size, color = ink, width = 320]: readonly [number, number, number, string?, number?]
) {
    context.font = `700 ${size}px system-ui, sans-serif`;
    context.fillStyle = color;
    context.fillText(text, x, y, width);
}

function plane(context: CanvasRenderingContext2D, x: number, y: number) {
    fill(context, [x - 27, y - 27, 54, 54, 27], '#209ee3');
    context.fillStyle = ink;
    context.beginPath();
    context.moveTo(x - 19, y - 1);
    context.lineTo(x + 15, y - 15);
    context.quadraticCurveTo(x + 18, y - 16, x + 17, y - 12);
    context.lineTo(x + 11, y + 15);
    context.quadraticCurveTo(x + 10, y + 18, x + 7, y + 16);
    context.lineTo(x - 4, y + 7);
    context.quadraticCurveTo(x - 7, y + 5, x - 4, y + 2);
    context.lineTo(x + 9, y - 8);
    context.lineTo(x - 9, y + 3);
    context.closePath();
    context.fill();
}

function telegram(context: CanvasRenderingContext2D) {
    fill(context, [0, 0, 390, 142, 0], '#192a3d');
    label(context, '15:30', [35, 38, 21]);
    fill(context, [133, 12, 124, 36, 18], '#03050b');
    fill(context, [227, 19, 22, 22, 11], '#191d2d');
    fill(context, [231, 22, 8, 8, 4], '#46567f');
    for (let bar = 0; bar < 4; bar += 1) {
        fill(context, [285 + bar * 8, 32 - bar * 4, 6, 6 + bar * 4, 2], ink);
    }
    fill(context, [326, 21, 33, 17, 5], ink);
    fill(context, [359, 26, 4, 7, 2], ink);
    plane(context, 46, 97);
    label(context, 'Telegram', [84, 111, 40]);
    for (const x of [324, 340, 356]) {
        fill(context, [x, 93, 8, 8, 4], blue);
    }

    fill(context, [0, 730, 390, 110, 0], '#192a3d');
    fill(context, [22, 748, 270, 56, 28], '#111f2e');
    label(context, 'Повідомлення', [45, 786, 25, '#9cb2c9', 229]);
    plane(context, 336, 776);
    fill(context, [128, 820, 134, 6, 3], ink);
}

function poll(context: CanvasRenderingContext2D, votes: number) {
    label(context, 'Хто грає?', [41, 303, 49]);
    label(context, 'П’ятниця · 19:00', [43, 348, 33, '#c2daee', 298]);
    label(context, `${votes} / 15`, [38, 438, 83, ink, 295]);
    fill(context, [44, 459, 288, 13, 6], '#102032');
    fill(context, [44, 459, (288 * votes) / 15, 13, 6], blue);
    fill(context, [44, 496, 40, 40, 20], '#199de5');
    context.strokeStyle = ink;
    context.lineWidth = 5;
    context.stroke(new Path2D('M54 516 L62 524 L75 509'));
    label(context, 'Граю', [102, 530, 39]);
    fill(context, [44, 557, 40, 40, 20], '#92acc6');
    fill(context, [48, 561, 32, 32, 16], panel);
    label(context, 'Не граю', [102, 591, 37, '#bdd3e8']);
}

function lineup(context: CanvasRenderingContext2D) {
    label(context, 'Три команди', [40, 309, 45, ink, 302]);
    for (const [index, [name, color]] of teams.entries()) {
        const y = 381 + 85 * index;
        label(context, name, [42, y, 34]);
        for (let player = 0; player < 5; player += 1) {
            fill(context, [43 + player * 59, y + 13, 51, 15, 7], color);
        }
    }
}

function match(context: CanvasRenderingContext2D, step: number) {
    const goal = step === 5;
    label(context, goal ? 'На полі' : 'Новий матч', [42, 309, 40, ink, 292]);
    fill(context, [42, 378, 49, 49, 25], teams[0][1]);
    fill(context, [287, 378, 49, 49, 25], teams[goal ? 1 : 2][1]);
    label(context, goal ? '1:0' : '0:0', [106, 444, 112, ink, 166]);
    if (goal) {
        label(context, 'Гол', [43, 524, 39]);
        label(context, 'Пас', [43, 583, 39]);
        label(context, '№16', [219, 524, 41, accent, 115]);
        label(context, '№2', [219, 583, 41, blue]);
    } else {
        label(context, 'Червоні', [43, 524, 39]);
        label(context, 'Сині', [43, 583, 39]);
    }
}

function conversation(
    context: CanvasRenderingContext2D,
    { step, votes, mascot }: { readonly step: number; readonly votes: number; readonly mascot: HTMLImageElement | null }
) {
    const sky = context.createLinearGradient(0, 150, 390, 730);
    sky.addColorStop(0, '#114358');
    sky.addColorStop(1, '#09192b');
    context.fillStyle = sky;
    context.fillRect(0, 0, 390, 840);
    telegram(context);
    fill(context, [14, 160, 344, 460, 28], panel);
    fill(context, [36, 175, 73, 73, 37], '#211625');
    if (mascot instanceof HTMLImageElement && mascot.complete && mascot.naturalWidth > 0) {
        context.drawImage(mascot, 41, 180, 63, 63);
    } else {
        label(context, 'R', [54, 228, 47, accent]);
    }
    label(context, 'Rondo', [121, 228, 47, accent]);
    if (step <= 1) {
        poll(context, votes);
    } else if (step === 2) {
        label(context, 'Заміна', [42, 314, 54]);
        label(context, '№5', [44, 409, 70, '#ff997c']);
        label(context, 'вибув', [215, 403, 33, ink, 116]);
        label(context, '№16', [44, 499, 70, blue, 160]);
        label(context, 'грає', [215, 491, 33]);
        label(context, '15 / 15', [45, 584, 48]);
    } else if (step === 3) {
        lineup(context);
    } else {
        match(context, step);
    }
    const replies = ['Я в грі!', '№16 у резерві', 'Я на заміну!', 'Граємо!', '', 'Гооол!', 'Граємо далі!'];
    fill(context, [64, 637, 311, 75, 28], '#176eaa');
    label(context, replies[step] ?? '', [84, 686, 34, ink, 225]);
    context.strokeStyle = '#98e5ff';
    context.lineWidth = 4;
    context.stroke(new Path2D('M319 678 L329 688 L347 666 M334 679 L342 688 L360 666'));
    const glass = context.createLinearGradient(0, 0, 390, 188);
    glass.addColorStop(0, '#f3f6ff21');
    glass.addColorStop(0.65, '#bddaff08');
    glass.addColorStop(0.655, '#ffffff00');
    context.fillStyle = glass;
    context.fillRect(0, 0, 390, 840);
}

export function phoneScreen(mascot: HTMLImageElement | null) {
    let paint: ((step: number, votes: number) => void) | null = null;
    const texture = actorTexture(780, 1680, context => {
        context.scale(2, 2);
        context.lineJoin = 'round';
        context.lineCap = 'round';
        paint = (step, votes) => conversation(context, { step, votes, mascot });
    });
    let lastStep = -1;
    let lastVotes = 0;
    let wasReady = false;
    const update = (progress: number) => {
        const votes = [5, 8, 12, 15][Math.round(3 * MathUtils.smoothstep(progress, 0.25, 0.9))] ?? 5;
        const step = matchChapter(progress);
        const ready = mascot instanceof HTMLImageElement && mascot.complete && mascot.naturalWidth > 0;
        if (step !== lastStep || votes !== lastVotes || ready !== wasReady) {
            wasReady = ready;
            paint?.(step, votes);
            texture.needsUpdate = true;
            lastStep = step;
            lastVotes = votes;
        }
    };
    update(0);
    return { texture, update };
}

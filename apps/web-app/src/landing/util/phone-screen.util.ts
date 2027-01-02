import { isDefined } from '@rnw-community/shared';

import { actorTexture } from './actor-texture.util.ts';
import { matchChapter } from './match-chapter.util.ts';
import { signups } from './signups.util.ts';

import type { usePhoneWords } from '../hook/use-phone-words.hook.ts';

type PhoneWords = ReturnType<typeof usePhoneWords>;

const ink = '#f9fbff';
const blue = '#55c2ff';
const accent = '#ffb46b';
const panel = '#23374c';
const colors = ['#fe6245', '#43e996', '#3b95ff'] as const;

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

function telegram(context: CanvasRenderingContext2D, step: number, words: PhoneWords) {
    fill(context, [0, 0, 390, 142, 0], '#192a3d');
    label(context, step < 5 ? '15:30' : '19:07', [35, 38, 21]);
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
    label(context, words.message, [45, 786, 25, '#9cb2c9', 229]);
    plane(context, 336, 776);
    fill(context, [128, 820, 134, 6, 3], ink);
}

function tally(context: CanvasRenderingContext2D, votes: number) {
    label(context, `${votes} / 15`, [38, 438, 83, ink, 295]);
    fill(context, [44, 459, 288, 13, 6], '#102032');
    fill(context, [44, 459, (288 * votes) / 15, 13, 6], blue);
}

function poll(context: CanvasRenderingContext2D, votes: number, words: PhoneWords) {
    label(context, words.question, [41, 303, 49, ink, 298]);
    label(context, words.date, [43, 348, 40, '#c2daee', 298]);
    if (votes > 0) {
        tally(context, votes);
    }
    fill(context, [44, 496, 40, 40, 20], '#199de5');
    context.strokeStyle = ink;
    context.lineWidth = 5;
    context.stroke(new Path2D('M54 516 L62 524 L75 509'));
    label(context, words.yes, [102, 530, 39, ink, 236]);
    fill(context, [44, 557, 40, 40, 20], '#92acc6');
    fill(context, [48, 561, 32, 32, 16], panel);
    label(context, words.no, [102, 591, 37, '#bdd3e8', 236]);
}

function match(context: CanvasRenderingContext2D, step: number, words: PhoneWords) {
    const goal = step === 5;
    label(context, goal ? words.time : words.newMatch, [42, 309, 48, ink, 292]);
    fill(context, [42, 378, 49, 49, 25], colors[0]);
    fill(context, [287, 378, 49, 49, 25], colors[goal ? 1 : 2]);
    label(context, goal ? '1:0' : '0:0', [106, 444, 112, ink, 166]);
    if (goal) {
        label(context, words.goal, [43, 524, 39, ink, 152]);
        label(context, words.assist, [43, 583, 39, ink, 152]);
        label(context, words.scorer, [215, 524, 53, accent, 144]);
        label(context, words.passer, [215, 583, 53, ink, 144]);
    } else {
        label(context, words.teams[0], [43, 524, 47]);
        label(context, words.teams[2], [43, 583, 47]);
    }
}

function conversation(
    context: CanvasRenderingContext2D,
    { step, votes, mascot }: { readonly step: number; readonly votes: number; readonly mascot: HTMLImageElement | null },
    words: PhoneWords
) {
    const sky = context.createLinearGradient(0, 150, 390, 730);
    sky.addColorStop(0, '#114358');
    sky.addColorStop(1, '#09192b');
    context.fillStyle = sky;
    context.fillRect(0, 0, 390, 840);
    telegram(context, step, words);
    fill(context, [14, 160, 344, 460, 28], panel);
    fill(context, [36, 175, 73, 73, 37], '#211625');
    if (isDefined(mascot)) {
        context.drawImage(mascot, 41, 180, 63, 63);
    } else {
        label(context, 'R', [54, 228, 47, accent]);
    }
    label(context, 'Rondo', [121, 228, 47, accent]);
    if (step <= 1) {
        poll(context, votes, words);
    } else {
        match(context, step, words);
    }
    if (step === 1) {
        fill(context, [14, 637, 344, 75, 28], panel);
        label(context, words.waiting, [30, 690, 45, accent, 315]);
    } else {
        const reply = step === 6 ? words.again : words.celebration;
        fill(context, [64, 637, 311, 75, 28], '#176eaa');
        label(context, step === 0 ? words.reply : reply, [84, 686, 34, ink, 225]);
        context.strokeStyle = '#98e5ff';
        context.lineWidth = 4;
        context.stroke(new Path2D('M319 678 L329 688 L347 666 M334 679 L342 688 L360 666'));
    }
    const glass = context.createLinearGradient(0, 0, 390, 188);
    glass.addColorStop(0, '#f3f6ff21');
    glass.addColorStop(0.65, '#bddaff08');
    glass.addColorStop(0.655, '#ffffff00');
    context.fillStyle = glass;
    context.fillRect(0, 0, 390, 840);
}

// Four screens share one atlas. Only the narrow tally strip varies during signups.
export function phoneScreen(mascot: HTMLImageElement | null, words: PhoneWords) {
    let painted = false;
    const paint = (context: CanvasRenderingContext2D) => {
        const image = mascot?.complete && mascot.naturalWidth > 0 ? mascot : null;
        painted = isDefined(image);
        context.lineJoin = 'round';
        context.lineCap = 'round';
        for (const [index, step] of [0, 1, 5, 6].entries()) {
            context.save();
            context.translate((index % 2) * 390, Math.floor(index / 2) * 840);
            conversation(context, { step, votes: step === 0 ? 0 : 15, mascot: image }, words);
            context.restore();
        }
    };
    const texture = actorTexture(780, 1680, paint);
    const counts = actorTexture(340, 140 * 11, context => {
        context.translate(-24, -350);
        for (let votes = 5; votes <= 15; votes += 1) {
            tally(context, votes);
            context.translate(0, 140);
        }
    });
    texture.repeat.set(0.5, 0.5);
    counts.repeat.y = 1 / 11;
    const update = (progress: number) => {
        if (!painted && mascot?.complete && mascot.naturalWidth > 0) {
            const context = texture.image.getContext('2d');
            if (isDefined(context)) {
                paint(context);
                texture.needsUpdate = true;
            }
        }
        const step = matchChapter(progress);
        texture.offset.set(step === 1 || step === 6 ? 0.5 : 0, step >= 5 ? 0 : 0.5);
        counts.offset.y = (15 - Math.max(5, Math.round(signups(progress)))) / 11;
        return step === 0;
    };
    return { texture, counts, update };
}

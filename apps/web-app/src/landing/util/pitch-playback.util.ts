import { chapterSpeed } from './chapter-speed.util.ts';
import { eyeOpening } from './eye-opening.util.ts';

export function pitchPlayback() {
    let desired = 0;
    let progress = 0;
    let x = 0;
    let y = 0;
    let horizontal = 0;
    let vertical = 0;
    let last = 0;
    let elapsed = 0;
    let resting = 0;
    let drag = 0;
    let holdUntil = 0;

    const advance = (time: number) => {
        const seconds = last === 0 ? 1 / 60 : Math.max(0, Math.min((time - last) / 1000, 0.05));
        elapsed += seconds;
        const ease = 1 - Math.exp(-10 * seconds);
        const speed = chapterSpeed(progress);
        const gap = desired - progress;
        const limit = Math.max(speed, gap < 0 ? 0.9 : 0, (Math.abs(gap) - 0.94) * 6);
        // Safari's quarter-stride bounce maps to less than 0.05 after snapProgress
        const nearStop = Math.abs(desired - Math.round(desired)) < 0.05;
        // Hold between slower scroll events. A snap settling ahead of us must never replay a shot
        if (!nearStop && gap > 0 && drag < -0.001) {
            holdUntil = time + 96;
        } else if (gap <= 0 || drag > 0 || time >= holdUntil) {
            holdUntil = 0;
            progress += Math.sign(gap) * Math.min(limit * seconds, Math.abs(gap) * ease);
        }
        drag = 0;
        x += (horizontal - x) * ease;
        y += (vertical - y) * ease;
        const moving = Math.abs(desired - progress) + Math.abs(horizontal - x) + Math.abs(vertical - y) > 0.001;
        last = time;
        if (!moving) {
            progress = desired;
        }
        resting = moving ? 0 : resting + seconds;
        // Don't freeze the host mid-blink when the resting scene goes to sleep
        const awake = resting < 5 || eyeOpening(elapsed) < 1;
        return { progress, x, y, elapsed, moving, awake, catchingUp: Math.abs(gap) > 1.15 };
    };
    const seek = (value: number, jump: boolean) => {
        drag += value - desired;
        desired = value;
        if (jump) {
            progress = value;
            holdUntil = 0;
            drag = 0;
        }
    };
    const tilt = (wake: () => void) => (left: number, top: number) => {
        if (Math.abs(horizontal - left) + Math.abs(vertical - top) < 0.003) {
            return;
        }
        horizontal = left;
        vertical = top;
        wake();
    };
    return { advance, seek, tilt };
}

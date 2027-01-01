import { goalProgress } from '../constant/goal-progress.constant.ts';

// Chapter units per second. A single swipe should give the pass as much time as the replay.
export function chapterSpeed(progress: number) {
    if (progress < 1) {
        return 0.93;
    }
    if (progress < 2) {
        return 0.46;
    }
    if (progress < 3.25) {
        return 0.83;
    }
    if (progress < goalProgress) {
        return 0.32;
    }
    if (progress < 5) {
        return 0.18;
    }
    return 0.43;
}

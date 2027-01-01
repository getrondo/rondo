import { goalProgress } from '../constant/goal-progress.constant.ts';

const steps = [0.9, 1.51, 2.8, 3.8, goalProgress, 5.7];

// Switch the narration and the Telegram display on the same frame, including when rewinding
export function matchChapter(progress: number) {
    const next = steps.findIndex(at => progress < at);
    return next === -1 ? steps.length : next;
}

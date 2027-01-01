// Safari can overshoot the first snap point by nearly a quarter of a chapter on the return swipe
const steps = [0.7, 1.8, 2.8, 3.8, 4.82, 5.7];

// Switch the narration and the Telegram display on the same frame, including when rewinding
export function matchChapter(progress: number) {
    const next = steps.findIndex(at => progress < at);
    return next === -1 ? steps.length : next;
}

import { expect, it } from '@effect/vitest';

import { matchChapter } from '../../src/landing/util/match-chapter.util.ts';
import { snapProgress } from '../../src/landing/util/snap-progress.util.ts';

it('keeps the poll and goal visible through Safari return swipes on iOS 26 and 27', () => {
    const stride = 392;
    const offsets = [0, 392, 784, 437, 303, 351, 360, 131, 0];
    const goal = [2352, 2058, 1890, 1879, 1935, 1960, 1723, 1512];
    const chapter = (offset: number) => matchChapter(snapProgress(offset / stride));

    expect(offsets.map(chapter)).toEqual([0, 1, 2, 1, 1, 1, 1, 0, 0]);
    expect(goal.map(chapter)).toEqual([6, 5, 5, 5, 5, 5, 4, 4]);
    expect(snapProgress(1879 / stride)).toBeGreaterThan(4.95);
});

it('preserves the chapter stops and passes through each midpoint in order', () => {
    const stops = Array.from({ length: 13 }, (_, index) => index / 2);
    expect(stops.map(snapProgress)).toEqual(stops);
});

it('moves monotonically in both directions and holds each stop through a quarter-stride overshoot', () => {
    const positions = Array.from({ length: 601 }, (_, index) => index / 100);
    const forward = positions.map(snapProgress);
    expect(forward).toEqual(forward.toSorted((left, right) => left - right));
    const backward = positions.toSorted((left, right) => right - left).map(snapProgress);
    expect(backward).toEqual(forward.toSorted((left, right) => right - left));
    for (const stop of [1, 2, 3, 4, 5]) {
        expect(matchChapter(snapProgress(stop - 0.25))).toBe(stop);
        expect(matchChapter(snapProgress(stop + 0.25))).toBe(stop);
    }
});

import { expect, it } from '@effect/vitest';

import { matchChapter } from '../../src/landing/util/match-chapter.util.ts';

it('keeps the goal chapter until the next match resets on the phone, even in reverse', () => {
    expect([4.81, 4.82, 5.5, 5.7, 6, 5.69, 4.81, 0].map(matchChapter)).toEqual([4, 5, 5, 6, 6, 5, 4, 0]);
});

it('keeps the poll visible while Safari settles on the first snap point', () => {
    const stride = 392;
    const offsets = [0, 392, 784, 437, 303, 351, 360, 131, 0];
    expect(offsets.map(offset => matchChapter(offset / stride))).toEqual([0, 1, 2, 1, 1, 1, 1, 0, 0]);
});

import { expect, it } from '@effect/vitest';

import { matchChapter } from '../../src/landing/util/match-chapter.util.ts';

it('keeps the goal chapter until the next match resets on the phone, even in reverse', () => {
    expect([4.81, 4.82, 5.5, 5.7, 6, 5.69, 4.81, 0].map(matchChapter)).toEqual([4, 5, 5, 6, 6, 5, 4, 0]);
});

it('introduces the reserve when the slot clears, including on rewind', () => {
    expect([1.25, 1.5, 1.51, 1.65, 2, 1.51, 1.5].map(matchChapter)).toEqual([1, 1, 2, 2, 2, 2, 1]);
});

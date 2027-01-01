import { expect, it } from '@effect/vitest';

import { chapterSpeed } from '../../src/landing/util/chapter-speed.util.ts';

it('gives the substitution, pass and change of teams time to read on a single swipe', () => {
    expect((1.84 - 1.25) / chapterSpeed(1.5)).toBeGreaterThan(1.2);
    expect((4.57 - 4.34) / chapterSpeed(4.4)).toBeGreaterThan(0.7);
    expect((4.82 - 4.57) / chapterSpeed(4.7)).toBeGreaterThan(0.75);
    expect((6 - 5.2) / chapterSpeed(5.5)).toBeGreaterThan(1.8);
});

import { expect, it } from '@effect/vitest';

import { pitchPlayback } from '../../src/landing/util/pitch-playback.util.ts';
import { snapProgress } from '../../src/landing/util/snap-progress.util.ts';

for (const frequency of [30, 60, 120]) {
    it(`tracks a swipe and reverses on the next frame at ${frequency} Hz`, () => {
        const clock = pitchPlayback();
        clock.seek(3.6, true);
        clock.advance(1000);
        const frames = Array.from({ length: frequency }, (_, index) => {
            const fraction = (index + 1) / frequency;
            clock.seek(3.6 + Math.min(1, fraction * 3), false);
            return clock.advance(1000 + fraction * 1000).progress;
        });
        expect(frames.at(-1)).toBeCloseTo(3.92, 2);
        expect(frames).toEqual([...new Set(frames)].toSorted((a, b) => a - b));
        clock.seek(3.8, false);
        expect(clock.advance(2000 + 1000 / frequency).progress).toBeLessThan(3.92);
    });

    it(`rewinds through a retracting target below the current frame at ${frequency} Hz`, () => {
        const clock = pitchPlayback();
        clock.seek(6, true);
        clock.advance(1000);
        clock.seek(3, false);
        let previous = 6;
        for (let frame = 1; frame <= frequency / 2; frame += 1) {
            const seconds = frame / frequency;
            clock.seek(3 + 3 * Math.max(0, seconds - 0.3), false);
            const { progress } = clock.advance(1000 + seconds * 1000);
            expect(progress).toBeLessThan(previous);
            previous = progress;
        }
    });

    it(`keeps moving forward or holds through a long snap from 4.4 to 4 at ${frequency} Hz`, () => {
        const clock = pitchPlayback();
        clock.seek(3, true);
        let previous = clock.advance(1000).progress;
        const settle = (2 * frequency) / 3;
        for (let frame = 1; frame <= frequency + settle; frame += 1) {
            const offset = Math.min(3 + (1.4 * frame) / frequency, 4.4 - (0.4 * (frame - frequency)) / settle);
            clock.seek(snapProgress(offset), false);
            const { progress } = clock.advance(1000 + (1000 * frame) / frequency);
            expect(progress).toBeGreaterThanOrEqual(previous);
            previous = progress;
        }
        expect(previous).toBeGreaterThan(3.6);
        expect(clock.advance(2800).progress).toBeGreaterThan(previous);
    });
}

it('catches up across chapters without a cut and limits the first frame after suspension', () => {
    const clock = pitchPlayback();
    clock.advance(100);
    clock.seek(4, false);
    const resumed = clock.advance(60_000);
    expect(resumed.progress).toBeGreaterThan(0);
    expect(resumed.progress).toBeLessThan(1);
    clock.seek(5, true);
    expect(clock.advance(60_016).progress).toBe(5);
});

it('holds a slow reversal between scroll events on a faster display', () => {
    const clock = pitchPlayback();
    clock.seek(3.6, true);
    clock.advance(1000);
    clock.seek(4.5, false);
    const held = clock.advance(1016).progress;
    for (let frame = 1; frame <= 48; frame += 2) {
        clock.seek(4.5 - (frame + 1) * 0.0025, false);
        expect(clock.advance(1016 + frame * (1000 / 120)).progress).toBe(held);
        expect(clock.advance(1016 + (frame + 1) * (1000 / 120)).progress).toBe(held);
    }
    expect(clock.advance(1516).progress).toBeGreaterThan(held);
});

it('rests after five seconds and wakes for the next swipe', () => {
    const clock = pitchPlayback();
    for (let frame = 1; frame <= 360; frame += 1) {
        clock.advance(frame * (1000 / 60));
    }
    expect(clock.advance(6016).awake).toBe(false);
    clock.seek(1, false);
    expect(clock.advance(6032).awake).toBe(true);
});

it('keeps moving forward while Safari settles after overshooting a stop', () => {
    const clock = pitchPlayback();
    clock.seek(3, true);
    clock.advance(1000);
    for (let frame = 1; frame <= 27; frame += 1) {
        clock.seek(snapProgress(3 + (1.25 * frame) / 27), false);
        clock.advance(1000 + (1000 * frame) / 60);
    }
    let previous = clock.advance(1450).progress;
    expect(previous).toBeGreaterThan(3);
    for (let frame = 1; frame <= 21; frame += 1) {
        clock.seek(snapProgress(4.25 - (0.25 * frame) / 21), false);
        const { progress } = clock.advance(1450 + (1000 * frame) / 60);
        expect(progress).toBeGreaterThan(previous);
        previous = progress;
    }
});

it('rewinds through three to zero without pausing when a second swipe interrupts the first', () => {
    const clock = pitchPlayback();
    clock.seek(6, true);
    let previous = clock.advance(1000).progress;
    clock.seek(3, false);
    for (let frame = 1; frame <= 60; frame += 1) {
        const { progress } = clock.advance(1000 + (1000 * frame) / 60);
        expect(progress).toBeLessThan(previous);
        previous = progress;
    }
    expect(previous).toBeGreaterThan(3);
    expect(previous).toBeLessThan(4);
    clock.seek(0, false);
    const rewind = Array.from({ length: 180 }, (_, index) => clock.advance(2000 + (1000 * (index + 1)) / 60).progress);
    expect(rewind.at(0)).toBeLessThan(previous);
    expect(rewind.at(-1)).toBe(0);
    expect(rewind).toEqual(rewind.toSorted((a, b) => b - a));
    const moving = rewind.filter(value => value > 0);
    expect(new Set(moving).size).toBe(moving.length);
});

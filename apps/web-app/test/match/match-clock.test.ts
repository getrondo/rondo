import { afterEach, expect, it, vi } from 'bun:test';

import { isDefined } from '@rnw-community/shared';

import { createClock } from '../../src/match/store/create-clock.store.ts';

const original = Object.getOwnPropertyDescriptor(globalThis, 'document');

afterEach(() => {
    vi.useRealTimers();
    if (isDefined(original)) {
        Object.defineProperty(globalThis, 'document', original);
    } else {
        Reflect.deleteProperty(globalThis, 'document');
    }
});

it('ticks only while running, catches up after unlocking and stops listening on unsubscribe', () => {
    vi.useFakeTimers({ now: 1000 });
    const page = new EventTarget();
    Object.defineProperty(globalThis, 'document', { configurable: true, value: page });
    const clock = createClock();
    const times: number[] = [];
    const notify = () => {
        times.push(clock.read());
    };

    const stop = clock.subscribe(true, notify);
    vi.advanceTimersByTime(249);
    expect(times).toStrictEqual([1000]);
    vi.advanceTimersByTime(1);
    expect(times).toStrictEqual([1000, 1250]);

    vi.setSystemTime(61_250);
    page.dispatchEvent(new Event('visibilitychange'));
    expect(times).toStrictEqual([1000, 1250, 61_250]);

    stop();
    const unsubscribe = clock.subscribe(false, notify);
    vi.advanceTimersByTime(1000);
    expect(times).toStrictEqual([1000, 1250, 61_250, 61_250]);
    page.dispatchEvent(new Event('visibilitychange'));
    expect(clock.read()).toBe(62_250);
    unsubscribe();
    vi.advanceTimersByTime(1000);
    page.dispatchEvent(new Event('visibilitychange'));
    expect(times).toStrictEqual([1000, 1250, 61_250, 61_250, 62_250]);
});

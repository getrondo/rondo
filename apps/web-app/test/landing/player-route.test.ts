import { expect, it } from '@effect/vitest';

import { formation } from '../../src/landing/constant/formation.constant.ts';
import { playerRoute } from '../../src/landing/util/player-route.util.ts';

it('keeps runners in separate lanes during the change of teams', () => {
    let closest = Infinity;
    for (let frame = 525; frame <= 600; frame += 1) {
        const runners = formation.map((_, index) => playerRoute(index, frame / 100));
        for (const [index, runner] of runners.entries()) {
            for (const other of runners.slice(index + 1)) {
                closest = Math.min(closest, Math.hypot(runner.left - other.left, runner.depth - other.depth));
            }
        }
    }
    expect(closest).toBeGreaterThan(0.7);
});

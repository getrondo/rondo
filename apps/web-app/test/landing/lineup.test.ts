import { expect, it } from '@effect/vitest';

import { formation } from '../../src/landing/constant/formation.constant.ts';
import { lineup } from '../../src/landing/util/lineup.util.ts';
import { signups } from '../../src/landing/util/signups.util.ts';

it('fills the poll before unfolding the three teams into separate lanes', () => {
    expect([0.24, 0.46, 0.9].map(signups)).toEqual([0, 5, 15]);
    const shirts = formation.map((_, index) => lineup(index, 1).number);
    expect(new Set(shirts).size).toBe(15);
    let closest = Infinity;
    for (let frame = 200; frame <= 300; frame += 1) {
        const players = formation.map((_, index) => lineup(index, frame / 100));
        for (const [index, player] of players.entries()) {
            for (const other of players.slice(index + 1)) {
                closest = Math.min(closest, Math.hypot(player.left - other.left, player.depth - other.depth));
            }
        }
    }
    expect(closest).toBeGreaterThan(0.65);
    expect(formation.map((_, index) => lineup(index, 2).unfold)).toEqual(formation.map(() => 0));
    expect(formation.map((_, index) => lineup(index, 3).unfold)).toEqual(formation.map(() => 1));
});

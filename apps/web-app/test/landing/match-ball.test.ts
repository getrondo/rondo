import { expect, it } from '@effect/vitest';
import { Vector3 } from 'three';

import { matchBall } from '../../src/landing/util/match-ball.util.ts';

it('holds the save, crosses the goal line, then resets at the centre spot', () => {
    const ball = new Vector3();
    expect(matchBall(ball, 3.88).y).toBeCloseTo(0.58);
    expect(matchBall(ball, 4).x).toBeCloseTo(-3.665);
    expect(matchBall(ball, 4).y).toBeCloseTo(0.26);
    expect(matchBall(ball, 4.06).y).toBeCloseTo(0.215);
    expect(matchBall(ball, 4.34).z).toBeCloseTo(-1.14);
    expect(matchBall(ball, 4.57).x).toBeCloseTo(2.26);
    expect(matchBall(ball, 4.66).x).toBeCloseTo(2.36);
    expect(matchBall(ball, 4.74).x).toBeGreaterThan(3.7);
    const radius = 0.215;
    expect(matchBall(ball, 4.81).x - radius).toBeLessThan(5);
    expect(matchBall(ball, 4.82).x - radius).toBeGreaterThan(5);
    expect(matchBall(ball, 5).x).toBeGreaterThan(5);
    expect(matchBall(ball, 6).toArray()).toEqual([0, 0.215, 0]);
});

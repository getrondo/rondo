import { ok } from 'node:assert/strict';

import { expect, it } from '@effect/vitest';
import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3 } from 'three';

import { matchBall } from '../../src/landing/util/match-ball.util.ts';
import { shotTrail } from '../../src/landing/util/shot-trail.util.ts';

it('keeps the pennant on the ball through the pass, finish and rewind', () => {
    const group = new Group();
    const update = shotTrail(group);
    const middle = group.children.at(1);
    ok(middle instanceof Mesh);
    const geometry: unknown = middle.geometry;
    ok(geometry instanceof BufferGeometry);
    const positions: unknown = geometry.getAttribute('position');
    ok(positions instanceof BufferAttribute);
    const end = positions.count / 2 - 1;
    const edge = (index: number) => new Vector3().fromBufferAttribute(positions, index);
    for (const progress of [3.81, 4.26, 4.68, 4.26]) {
        update(progress);
        expect(middle.visible).toBe(true);
        const tip = edge(end).lerp(edge(positions.count - 1), 0.5);
        expect(tip.distanceTo(matchBall(new Vector3(), progress))).toBeLessThan(0.00001);
    }
    for (const progress of [0, 3, 4, 5, 6]) {
        update(progress);
        expect(middle.visible).toBe(false);
    }
});

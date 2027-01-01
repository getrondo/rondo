import { describe, it, expect } from '@effect/vitest';
import { testId } from '@rondo/contracts/testing';

import { actionCallback } from '../../src/@generic/util/action-callback.util.ts';
import { gameCallback } from '../../src/@generic/util/game-callback.util.ts';
import { groupCallback } from '../../src/@generic/util/group-callback.util.ts';
import { menuCallback } from '../../src/@generic/util/menu-callback.util.ts';
import { newGameCallback } from '../../src/@generic/util/new-game-callback.util.ts';
import { parseMenuTap } from '../../src/@generic/util/parse-menu-tap.util.ts';
import { recordCallback } from '../../src/@generic/util/record-callback.util.ts';
import { teamsCallback } from '../../src/@generic/util/teams-callback.util.ts';

const id = '00000000-0000-0000-0000-000000000001';

const short = 'AAAAAAAAAAAAAAAAAAAAAQ';

const base = { sessionId: testId.session(id), version: 123_456, page: 2 };

describe('Telegram callback data', () => {
    it('round trips every family within the 64 byte button limit', () => {
        const menu = menuCallback.build('g', short, 2);
        const create = newGameCallback.build(42, 'vs', short);
        const game = gameCallback.build('pa', short, -1_000_000_000_000, '', 'f');
        const group = groupCallback.build('p:0', -123);
        const record = recordCallback.build(base.sessionId, 's', '1-2', 10, 12, short);
        const teams = teamsCallback.build(base, 'J', [short, 1]);
        const action = actionCallback.build(testId.action(id), 'y');
        expect(parseMenuTap(menu)).toEqual({ family: 'm', screen: 'g', id: short, args: ['2'] });
        expect(parseMenuTap(create)).toEqual({ family: 'n', revision: '42', op: 'vs', arg: short });
        expect(parseMenuTap(game)).toEqual({ family: 'c', op: 'pa', id: short, args: ['-1000000000000', '', 'f'] });
        expect(parseMenuTap(group)).toEqual({ family: 'g', op: 'p', value: '0', chatId: -123 });
        expect(recordCallback.parse(record)).toEqual({ sessionId: id, op: 's', args: ['1-2', '10', '12', short] });
        expect(parseMenuTap(teams)).toEqual({ family: 't', tap: { ...base, op: 'J', args: [short, '1'] } });
        expect(actionCallback.parse(action)).toEqual({ actionId: id, answer: 'y' });
        expect(Math.max(...[menu, create, game, group, record, teams, action].map(value => Buffer.byteLength(value)))).toBeLessThanOrEqual(
            64
        );
    });

    it('reads the buttons in previously sent messages', () => {
        expect(menuCallback.parse('m:rr:AAAAAAAAAAAAAAAAAAAAAQ:d:2')).toEqual({ family: 'm', screen: 'rr', id: short, args: ['d', '2'] });
        expect(newGameCallback.parse('n:27:ok')).toEqual({ family: 'n', revision: '27', op: 'ok', arg: '' });
        expect(gameCallback.parse('c:ok:23:0')).toEqual({ family: 'c', op: 'ok', id: '23', args: ['0'] });
        expect(groupCallback.parse('g:m:1:-112')).toEqual({ family: 'g', op: 'm', value: '1', chatId: -112 });
        expect(recordCallback.parse('r:AAAAAAAAAAAAAAAAAAAAAQ:w:2')).toEqual({ sessionId: id, op: 'w', args: ['2'] });
        expect(teamsCallback.parse('t:AAAAAAAAAAAAAAAAAAAAAQ:123456:2:Q:3:4:5')).toEqual({ ...base, op: 'Q', args: ['3', '4', '5'] });
        expect(actionCallback.parse('act:00000000-0000-0000-0000-000000000001:e')).toEqual({ actionId: id, answer: 'e' });
    });
});

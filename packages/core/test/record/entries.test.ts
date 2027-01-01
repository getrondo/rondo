import { expect, layer } from '@effect/vitest';
import { testId, requiredId } from '@rondo/contracts/testing';
import { DbService, gameEntry } from '@rondo/db';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { GameRecordService } from '../../src/record/service/game-record.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { playedGame } from '../@generic/util/played-game.util.ts';

const happenedAt = new Date('2026-12-04T20:30:00Z');

layer(CoreTestLayer, { timeout: 60_000 })('game entries', it => {
    it.effect('preserves valid entries in order and logs all skipped ids once per load', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const records = yield* GameRecordService;
            const { sessionId, people } = yield* playedGame('record-entries', 1, 94_000);
            const personId = requiredId(people[0]);
            const row = { sessionId, personId, isAdmin: false, happenedAt };
            const first = { kind: 'winner', team: 1 };
            const second = { kind: 'winner', team: 2 };
            const skipped = [
                testId.entry('00000000-0000-4000-8000-000000000001'),
                testId.entry('00000000-0000-4000-8000-000000000002')
            ] as const;
            yield* db.insert(gameEntry).values([
                { ...row, body: first },
                { ...row, id: skipped[0], body: { kind: 'winner', team: 'synthetic-private-value' } },
                { ...row, id: skipped[1], body: { kind: 'unknown' } },
                { ...row, body: second }
            ]);
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const view = yield* records.load(sessionId).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));

            expect(view.entries.map(entry => entry.body)).toEqual([first, second]);
            expect(logs.flat()).toEqual(['game_entry_invalid', { entryIds: skipped }]);
        })
    );
});

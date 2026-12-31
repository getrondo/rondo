import { randomUUID } from 'node:crypto';

import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { addEntries, loadGame, type NewEntry } from '@rondo/core/record/game-record.service';
import { raceDatabaseUrl } from '@rondo/core/testing/local-postgres.layer';
import { makeRecorder } from '@rondo/telegram/testing/recording-telegram.layer';
import * as Effect from 'effect/Effect';
import * as Random from 'effect/Random';

import { kickOff, matchNight } from './support/match-night';
import { raceMenuLayer } from './support/test-layer';

const recorder = makeRecorder();
const withoutPostgres = isEmptyString(raceDatabaseUrl);

layer(raceMenuLayer(recorder), { timeout: 120_000, excludeTestServices: true })('the record on a real Postgres', it => {
    it.effect.skipIf(withoutPostgres)('keeps every goal once when phones send, and send again, at the same moment', () =>
        Effect.gen(function* () {
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            const { sessionId, people } = yield* matchNight(`record-race-${performance.now()}`, {
                groupChatId: -adminId,
                adminId,
                teams: 2
            });
            const now = new Date(kickOff);
            const phones = people.slice(0, 4).map(personId => ({
                personId,
                entries: [0, 1, 2].map((): NewEntry => ({
                    id: randomUUID(),
                    happenedAt: now,
                    body: { kind: 'goal', matchId: sessionId, teams: [1, 2], side: 0, field: 1 }
                }))
            }));
            const sends = [...phones, ...phones, ...phones].map(phone => addEntries({ ...phone, sessionId, now }));
            yield* Effect.all(sends, { concurrency: 'unbounded' });
            const { entries, record } = yield* loadGame(sessionId);

            expect(entries).toHaveLength(12);
            expect(record.matches.map(({ score }) => score)).toStrictEqual([[12, 0]]);
        })
    );
});

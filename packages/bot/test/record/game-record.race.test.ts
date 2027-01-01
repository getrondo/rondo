import { randomUUID } from 'node:crypto';

import { layer, expect } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { requiredId, testId } from '@rondo/contracts/testing';
import { GameRecordService } from '@rondo/core';
import { raceDatabaseUrl } from '@rondo/core/testing';
import { recordTelegram } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';
import * as Random from 'effect/Random';

import { matchTurn } from '../../src/record/util/match-turn.util.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { RaceMenuLayer } from '../@generic/layer/race-menu.layer.ts';
import { matchNight } from '../@generic/util/match-night.util.ts';
import { postedNight } from '../@generic/util/posted-night.util.ts';

const withoutPostgres = isEmptyString(raceDatabaseUrl);

layer(RaceMenuLayer, { timeout: 120_000, excludeTestServices: true })('the record on a real Postgres', it => {
    it.effect.skipIf(withoutPostgres)('counts one match when a board finish races a card tap and a retry', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            const { sessionId, people, group, playerNumbered } = yield* postedNight(recorder, `board-race-${adminId}`, {
                adminId,
                teams: 3
            });
            const player = playerNumbered(1);
            yield* group.tap(player, '➕ Матч');
            const now = new Date(testClock.kickOff);
            const finish = service.addEntries({
                sessionId,
                personId: requiredId(people[0]),
                now,
                entries: [
                    {
                        id: testId.entry(randomUUID()),
                        happenedAt: now,
                        body: {
                            kind: 'score',
                            teams: [1, 2],
                            field: 1,
                            matchId: testId.match(randomUUID()),
                            goals: [0, 0]
                        }
                    }
                ]
            });
            yield* Effect.all([group.tapCard(player, '🤝'), finish, finish], { concurrency: 3 });
            const { entries, record } = yield* service.load(sessionId);
            expect(record.matches).toMatchObject([{ score: [0, 0] }]);
            expect(record.waiting).toHaveLength(0);
            expect(entries.filter(entry => entry.body.kind === 'score')).toHaveLength(1);
            if (entries[0]?.body.kind === 'outcome') {
                expect(entries).toHaveLength(2);
            } else {
                expect(entries).toHaveLength(1);
                expect(group.toast()).toBe('Уже записано: 🔴 0:0 🔵');
            }
        })
    );

    it.effect.skipIf(withoutPostgres)('accepts only one of two players answering the same field position concurrently', () =>
        recordTelegram(function* () {
            const service = yield* GameRecordService;
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            const { sessionId, people } = yield* matchNight(`record-match-race-${performance.now()}`, {
                adminId,
                groupChatId: -adminId,
                teams: 3
            });
            const now = new Date(testClock.kickOff);
            const { position, teams } = matchTurn(yield* service.load(sessionId), 1);
            const writes = people.slice(0, 2).map((personId, index) =>
                service.addEntries({
                    sessionId,
                    personId,
                    now,
                    isCurrent: view => matchTurn(view, 1).position === position,
                    entries: [
                        {
                            id: testId.entry(randomUUID()),
                            happenedAt: now,
                            body: { kind: 'outcome', teams, field: 1, winner: index + 1, matchId: testId.match(randomUUID()) }
                        }
                    ]
                })
            );
            expect(writes).toHaveLength(2);
            const views = yield* Effect.all(writes, { concurrency: 2 });
            expect(views.map(view => view.entries.length)).toStrictEqual([1, 1]);
            expect(views[0]?.record.matches).toStrictEqual(views[1]?.record.matches);
        })
    );

    it.effect.skipIf(withoutPostgres)('keeps every goal once when phones send, and send again, at the same moment', () =>
        recordTelegram(function* () {
            const gameRecordService = yield* GameRecordService;

            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            const { sessionId, people } = yield* matchNight(`record-race-${performance.now()}`, {
                groupChatId: -adminId,
                adminId,
                teams: 2
            });
            const now = new Date(testClock.kickOff);
            const matchId = testId.match(randomUUID());
            const phones = people.slice(0, 4).map(personId => ({
                personId,
                entries: [0, 1, 2].map((): Parameters<typeof gameRecordService.addEntries>[0]['entries'][number] => ({
                    id: testId.entry(randomUUID()),
                    happenedAt: now,
                    body: { kind: 'goal', matchId, teams: [1, 2], side: 0, field: 1 }
                }))
            }));
            const sends = [...phones, ...phones, ...phones].map(phone => gameRecordService.addEntries({ ...phone, sessionId, now }));
            yield* Effect.all(sends, { concurrency: 'unbounded' });
            const { entries, record } = yield* gameRecordService.load(sessionId);

            expect(entries).toHaveLength(12);
            expect(record.matches.map(({ score }) => score)).toStrictEqual([[12, 0]]);
        })
    );
});

import { it, expect } from '@effect/vitest';
import { ApprovalRowSchema, GameDecisionRowSchema } from '@rondo/contracts';
import { seedConfig } from '@rondo/core/testing';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { parseApprovals } from '../../src/approval/util/parse-approvals.util.ts';
import { parseGameDecisions } from '../../src/approval/util/parse-game-decisions.util.ts';

it.effect('reads approval rows with and without a source chat and writes the same operator lines', () =>
    Effect.gen(function* () {
        const config = seedConfig('demo');
        for (const chat of [{}, { chatId: '-8' }]) {
            const row = { raw: 'runner', tgUserId: '9007199254740993', messageId: '5', date: '2026-04-04', ...chat };
            const line = Object.values(row).join('|');
            const parsed = yield* parseApprovals(line, config);
            const decoded = yield* Schema.decodeEffect(ApprovalRowSchema)(row);
            const { raw, ...fields } = decoded;
            expect(parsed).toStrictEqual([{ ...fields, nickname: raw, aliasNorm: raw }]);
            const encoded = yield* Schema.encodeEffect(ApprovalRowSchema)(decoded);
            const output = Object.values(encoded).join('|');
            expect(output).toBe(line);
            const restored = yield* parseApprovals(output, config);
            expect(restored).toStrictEqual(parsed);
            for (const bad of [{ tgUserId: '0' }, { messageId: 'NaN' }, { date: '04-04' }, { chatId: '2.5' }]) {
                const invalid = { ...row, ...bad };
                const rejected = yield* Effect.isFailure(Schema.decodeEffect(ApprovalRowSchema)(invalid));
                expect(rejected).toBe(true);
                const parserRejected = yield* Effect.isFailure(parseApprovals(Object.values(invalid).join('|'), config));
                expect(parserRejected).toBe(true);
            }
        }
    })
);

it.effect('writes only final operator decisions and preserves the sport and date', () =>
    Effect.gen(function* () {
        for (const status of ['played', 'cancelled']) {
            const line = `2026-04-04|beach_volleyball|${status}`;
            const released = { date: '2026-04-04', sport: 'beach_volleyball', status };
            const decoded = yield* Schema.decodeUnknownEffect(GameDecisionRowSchema)(released);
            expect(decoded).toStrictEqual(released);
            const wire = yield* Schema.encodeEffect(GameDecisionRowSchema)(decoded);
            const output = Object.values(wire).join('|');
            expect(output).toBe(line);
            const parsed = yield* parseGameDecisions(output);
            expect(parsed).toStrictEqual([released]);
        }
        expect(Schema.is(GameDecisionRowSchema)({ date: '2026-04-04', sport: 'football', status: 'open' })).toBe(false);
        const rejected = yield* Effect.isFailure(parseGameDecisions('2026-04-04|football|open'));
        expect(rejected).toBe(true);
    })
);

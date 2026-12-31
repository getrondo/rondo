import { isNotEmptyString } from '@rnw-community/shared';
import { GameDecisionRowSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

const decodeDecision = Schema.decodeUnknownEffect(GameDecisionRowSchema);

export const parseGameDecisions = Effect.fn('Approvals.parseGameDecisions')(function* (file: string) {
    const decisions = [];

    for (const line of file.split('\n').filter(value => isNotEmptyString(value.trim()))) {
        const [date, sport, status] = line.split('|').map(part => part.trim());
        const decision = yield* decodeDecision({ date, sport, status });
        decisions.push(decision);
    }

    return decisions;
});

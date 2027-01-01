import { expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';

import { ActionFailedError } from '../../src/@generic/error/action-failed.error.ts';
import { causeCodes } from '../../src/@generic/util/cause-codes.util.ts';

it.effect('reports span names from the defect outwards without the message or span attributes', () =>
    Effect.gen(function* () {
        const inner = Effect.fn('Team.inner')(function* () {
            return yield* Effect.die(new TypeError('Synthetic Sender 87543219'));
        });
        const outer = Effect.fn('Bot.outer')(function* () {
            yield* Effect.annotateCurrentSpan('sender', 'Synthetic Sender 87543219');
            return yield* inner();
        });
        const cause = yield* Effect.flip(Effect.sandbox(outer()));

        expect(causeCodes(cause)).toBe('defect TypeError Team.inner Bot.outer');
    })
);

it('keeps the refusal code without private action parameters', () => {
    const error = ActionFailedError.make({ failure: { code: 'notice_missed', chats: 'Synthetic Sender', sent: '87543219' } });

    expect(causeCodes(Cause.fail(error))).toBe('ActionFailedError notice_missed');
});

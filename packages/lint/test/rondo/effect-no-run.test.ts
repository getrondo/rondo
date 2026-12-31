import { effectNoRunRule } from '../../src/rondo/rule/effect-no-run.rule.ts';
import { createRuleTester } from '../@generic/util/create-rule-tester.util.ts';

const filename = '/r/packages/core/src/game/service/game.service.ts';

createRuleTester().run('effect-no-run', effectNoRunRule, {
    valid: [{ filename, code: 'Effect.succeed(1);' }],
    invalid: ['Effect.runSync(effect);', 'runtime.runPromise(effect);'].map(code => ({ filename, code, errors: 1 }))
});

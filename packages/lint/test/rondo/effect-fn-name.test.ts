import { effectFnNameRule } from '../../src/rondo/rule/effect-fn-name.rule.ts';
import { createRuleTester } from '../@generic/util/create-rule-tester.util.ts';

const filename = '/r/packages/core/src/game/service/game.service.ts';

createRuleTester().run('effect-fn-name', effectFnNameRule, {
    valid: [{ filename, code: "class A extends Context.Service()('A') { static make = { go: Effect.fn('A.go')(() => 1) } }" }],
    invalid: [
        "class A extends Context.Service()('A') { static make = { go: Effect.fn('B.go')(() => 1) } }",
        "class A extends Context.Service()('A') { static make() { const go = Effect.fn('A.stop')(() => 1); } }"
    ].map(code => ({ filename, code, errors: 1 }))
});

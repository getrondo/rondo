import { effectServiceIdRule } from '../../src/rondo/rule/effect-service-id.rule.ts';
import { createRuleTester } from '../@generic/util/create-rule-tester.util.ts';

const filename = '/r/packages/core/src/game/service/game.service.ts';

createRuleTester().run('effect-service-id', effectServiceIdRule, {
    valid: [{ filename, code: "class A extends Context.Service()('@rondo/core/A') {}" }],
    invalid: ["class A extends Context.Service()('@rondo/other/A') {}", "class A extends Context.Service()('@rondo/core/B') {}"].map(
        code => ({ filename, code, errors: 1 })
    )
});

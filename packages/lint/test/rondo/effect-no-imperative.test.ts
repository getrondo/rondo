import { effectNoImperativeRule } from '../../src/rondo/rule/effect-no-imperative.rule.ts';
import { createRuleTester } from '../@generic/util/create-rule-tester.util.ts';

const filename = '/r/packages/core/src/game/service/game.service.ts';

createRuleTester().run('effect-no-imperative', effectNoImperativeRule, {
    valid: [{ filename, code: "import * as Effect from 'effect/Effect'; Effect.fail('x');" }],
    invalid: [
        "import * as Effect from 'effect/Effect'; throw failure;",
        "import * as Effect from 'effect/Effect'; try {} catch {}",
        "import * as Effect from 'effect/Effect'; new Promise(resolve);"
    ].map(code => ({ filename, code, errors: 1 }))
});

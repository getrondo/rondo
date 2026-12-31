import { sharedGuardsRule } from '../../src/rondo/rule/shared-guards.rule.ts';
import { createRuleTester } from '../@generic/util/create-rule-tester.util.ts';

const filename = '/r/packages/core/src/game/service/game.service.ts';

createRuleTester().run('shared-guards', sharedGuardsRule, {
    valid: [{ filename, code: "isDefined(value); typeof window === 'undefined';" }],
    invalid: [
        'value === null;',
        "typeof value === 'string';",
        'value.length > 0;',
        'Array.isArray(value);',
        '!value.length;',
        'error instanceof Error;'
    ].map(code => ({ filename, code, errors: 1 }))
});

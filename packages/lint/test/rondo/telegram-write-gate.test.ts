import { telegramWriteGateRule } from '../../src/rondo/rule/telegram-write-gate.rule.ts';
import { createRuleTester } from '../@generic/util/create-rule-tester.util.ts';

const filename = '/r/packages/core/src/game/service/game.service.ts';

createRuleTester().run('telegram-write-gate', telegramWriteGateRule, {
    valid: [{ filename, code: "api.getChat(1); telegram.call('answerCallbackQuery', () => true);" }],
    invalid: ["api.sendMessage(1, 'hi');", "telegram.call('sendPoll', () => true);", 'api[method]();'].map(code => ({
        filename,
        code,
        errors: 1
    }))
});

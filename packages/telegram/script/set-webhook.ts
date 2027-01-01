import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import { LocaleEnum } from '@rondo/contracts';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { adminCommands, memberCommands, TelegramService } from '../src/index.ts';

import type { BotCommandScope } from 'grammy/types';

const program = Effect.gen(function* () {
    const telegram = yield* TelegramService;
    const url = yield* Config.String('RONDO_WEBHOOK_URL');
    const secret = yield* Config.Redacted('TELEGRAM_WEBHOOK_SECRET');

    yield* telegram.call('setWebhook', api =>
        api.setWebhook(url, {
            secret_token: Redacted.value(secret),
            allowed_updates: ['message', 'poll_answer', 'callback_query', 'chat_member', 'my_chat_member'],
            max_connections: 1,
            drop_pending_updates: false
        })
    );
    const owners = yield* Config.String('RONDO_OWNER_TG_USER_IDS').pipe(Config.withDefault(''));
    const register = Effect.fn('Webhook.register')(function* (scope: BotCommandScope, commands: typeof memberCommands) {
        yield* telegram.call('setMyCommands', api => api.setMyCommands([...commands.uk], { scope }));
        for (const locale of Object.values(LocaleEnum)) {
            yield* telegram.call('setMyCommands', api => api.setMyCommands([...commands[locale]], { scope, language_code: locale }));
        }
        // Remove the previous language-specific override so Telegram uses the Ukrainian default
        yield* telegram.call('deleteMyCommands', api => api.deleteMyCommands({ scope, language_code: 'ru' }));
    });
    yield* register({ type: 'all_private_chats' }, memberCommands);
    for (const owner of owners.split(',').filter(part => /^\d+$/u.test(part.trim()))) {
        yield* register({ type: 'chat', chat_id: Number(owner.trim()) }, adminCommands);
    }
    const info = yield* telegram.call('getWebhookInfo', api => api.getWebhookInfo());
    yield* Effect.logInfo(`webhook set: ${info.url} pending=${info.pending_update_count}`);
});

NodeRuntime.runMain(program.pipe(Effect.provide(TelegramService.layer)));

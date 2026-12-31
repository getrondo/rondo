import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import { Api } from 'grammy';

import { timeoutSeconds } from '../constant/timeout-seconds.constant.ts';
import { makeTelegramClient } from '../provider/make-telegram-client.provider.ts';

export class TelegramService extends Context.Service<TelegramService>()('@rondo/telegram/TelegramService', {
    make: Effect.gen(function* () {
        const token = yield* Config.Redacted('TELEGRAM_BOT_TOKEN');

        return makeTelegramClient(new Api(Redacted.value(token), { timeoutSeconds }));
    })
}) {
    static readonly layer = Layer.effect(TelegramService, TelegramService.make);
}

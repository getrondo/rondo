import { AiGatewayService, AssistantLayer } from '@rondo/assistant';
import 'server-only';
import { BotLayer } from '@rondo/bot';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

export const serverRuntime = ManagedRuntime.make(
    AssistantLayer.pipe(
        Layer.provide(AiGatewayService.layer),
        Layer.provideMerge(BotLayer.pipe(Layer.provideMerge(CoreLayer))),
        Layer.provideMerge(DbService.layer),
        Layer.merge(TelegramService.layer)
    )
);

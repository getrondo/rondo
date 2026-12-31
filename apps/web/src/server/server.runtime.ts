import { AiGatewayService, AssistantLayer } from '@rondo/assistant';
import 'server-only';
import { DialogService } from '@rondo/bot/dialog/service/dialog.service';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

export const serverRuntime = ManagedRuntime.make(
    AssistantLayer.pipe(
        Layer.provide(AiGatewayService.layer),
        Layer.provideMerge(Layer.merge(CoreLayer, DialogService.layer)),
        Layer.provideMerge(DbService.layer),
        Layer.merge(TelegramService.layer)
    )
);

import 'server-only';
import { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

export const serverRuntime = ManagedRuntime.make(
    Layer.mergeAll(CoreLayer.pipe(Layer.provideMerge(DbService.layer)), TelegramService.layer, AiGateway.layer)
);

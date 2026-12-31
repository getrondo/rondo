import { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import 'server-only';
import { DialogService } from '@rondo/bot/dialog/service/dialog.service';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

export const serverRuntime = ManagedRuntime.make(
    Layer.mergeAll(
        Layer.merge(CoreLayer, DialogService.layer).pipe(Layer.provideMerge(DbService.layer)),
        TelegramService.layer,
        AiGateway.layer
    )
);

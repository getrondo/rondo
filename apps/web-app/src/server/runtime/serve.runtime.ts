import { AiGatewayService, AssistantLayer } from '@rondo/assistant';
import 'server-only';
import { BotLayer } from '@rondo/bot';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import { after } from 'next/server';

import type { httpRoute } from '../handler/http-route.handler.ts';

const serverRuntime = ManagedRuntime.make(
    AssistantLayer.pipe(
        Layer.provide(AiGatewayService.layer),
        Layer.provideMerge(BotLayer.pipe(Layer.provideMerge(CoreLayer))),
        Layer.provideMerge(DbService.layer),
        Layer.merge(TelegramService.layer)
    )
);

export const serve = (route: ReturnType<typeof httpRoute>) => (request: Request) =>
    serverRuntime.runPromise(route(request, work => after(() => serverRuntime.runPromise(work))));

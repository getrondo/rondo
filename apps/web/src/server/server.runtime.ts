import 'server-only';
import { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import { Access } from '@rondo/core/access/admin-access';
import { DbService } from '@rondo/db';
import { TelegramService } from '@rondo/telegram';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

export const serverRuntime = ManagedRuntime.make(Layer.mergeAll(DbService.layer, TelegramService.layer, AiGateway.layer, Access.layer));

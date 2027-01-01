import type { BotLayer } from '../layer/bot.layer.ts';
import type * as Layer from 'effect/Layer';

export type BotServicesType = Layer.Success<typeof BotLayer>;

import { AssistantTestLayer } from '@rondo/assistant/testing';
import { CoreTestLayer } from '@rondo/core/testing';
import * as Layer from 'effect/Layer';

import { BotLayer } from '../../../src/update/layer/bot.layer.ts';

export const BotTestLayer = (model: Parameters<typeof AssistantTestLayer>[0]) =>
    Layer.merge(BotLayer, AssistantTestLayer(model)).pipe(Layer.provideMerge(CoreTestLayer));

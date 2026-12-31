import * as Layer from 'effect/Layer';

import { makeGateway } from '../../@generic/provider/make-gateway.provider.ts';
import { AiGatewayService } from '../../@generic/service/ai-gateway.service.ts';

import { AssistantLayer } from './assistant.layer.ts';

import type { LanguageModel } from 'ai';

export const AssistantTestLayer = (model: LanguageModel) =>
    AssistantLayer.pipe(Layer.provide(Layer.succeed(AiGatewayService, makeGateway(model))));

import { createGateway } from 'ai';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';

import { assistantModel } from '../constant/assistant-model.constant.ts';
import { makeGateway } from '../provider/make-gateway.provider.ts';

export class AiGatewayService extends Context.Service<AiGatewayService>()('@rondo/assistant/AiGatewayService', {
    make: Effect.gen(function* () {
        const apiKey = yield* Config.option(Config.Redacted('AI_GATEWAY_API_KEY'));
        const gateway = createGateway(Option.isSome(apiKey) ? { apiKey: Redacted.value(apiKey.value) } : {});

        return makeGateway(gateway(assistantModel.gatewayId));
    })
}) {
    static readonly layer = Layer.effect(AiGatewayService, AiGatewayService.make);
}

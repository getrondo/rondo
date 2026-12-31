import { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import { LocalPostgresLayer, raceDatabaseUrl, CoreTestLayer } from '@rondo/core/testing';
import { MockLanguageModelV4 } from 'ai/test';
import * as Layer from 'effect/Layer';

import { DialogService } from '../../src/dialog/service/dialog.service.ts';

import { fixedClockLayer } from './fixed-clock';

const silentModel = new MockLanguageModelV4({ doGenerate: async () => await Promise.reject(new Error('gateway down')) });

export const menuTestLayer = Layer.mergeAll(
    DialogService.layer.pipe(Layer.provideMerge(CoreTestLayer)),
    AiGateway.layerFor(silentModel),
    fixedClockLayer
);

export const raceMenuLayer = Layer.mergeAll(
    DialogService.layer.pipe(Layer.provideMerge(LocalPostgresLayer(raceDatabaseUrl))),

    AiGateway.layerFor(silentModel),
    fixedClockLayer
);

export const adminNumbered = (id: number, languageCode = 'uk') => ({
    id,
    is_bot: false as const,
    first_name: `Admin ${id}`,
    language_code: languageCode
});

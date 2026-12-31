import { AssistantTestLayer } from '@rondo/assistant/testing';
import { LocalPostgresLayer, raceDatabaseUrl, CoreTestLayer } from '@rondo/core/testing';
import { MockLanguageModelV4 } from 'ai/test';
import * as Layer from 'effect/Layer';

import { DialogService } from '../../src/dialog/service/dialog.service.ts';

import { fixedClockLayer } from './fixed-clock';

const silentModel = new MockLanguageModelV4({ doGenerate: async () => await Promise.reject(new Error('gateway down')) });

export const menuTestLayer = Layer.merge(DialogService.layer, AssistantTestLayer(silentModel)).pipe(
    Layer.provideMerge(CoreTestLayer),
    Layer.merge(fixedClockLayer)
);

export const raceMenuLayer = Layer.merge(DialogService.layer, AssistantTestLayer(silentModel)).pipe(
    Layer.provideMerge(LocalPostgresLayer(raceDatabaseUrl)),
    Layer.merge(fixedClockLayer)
);

export const adminNumbered = (id: number, languageCode = 'uk') => ({
    id,
    is_bot: false as const,
    first_name: `Admin ${id}`,
    language_code: languageCode
});

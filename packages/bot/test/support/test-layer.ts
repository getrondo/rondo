import { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import { Access } from '@rondo/core/access/admin-access';
import { localPostgresLayer, raceDatabaseUrl } from '@rondo/core/testing/local-postgres.layer';
import { testDbLayer } from '@rondo/db/testing/test-db.layer';
import { MockLanguageModelV4 } from 'ai/test';
import * as Layer from 'effect/Layer';

import { fixedClockLayer } from './fixed-clock';

const silentModel = new MockLanguageModelV4({ doGenerate: async () => await Promise.reject(new Error('gateway down')) });

export const menuTestLayer = Layer.mergeAll(testDbLayer, AiGateway.layerFor(silentModel), Access.layerFor([42n]), fixedClockLayer);

export const raceMenuLayer = Layer.mergeAll(
    localPostgresLayer(raceDatabaseUrl),

    AiGateway.layerFor(silentModel),
    Access.layerFor([42n]),
    fixedClockLayer
);

export const adminNumbered = (id: number, languageCode = 'uk') => ({
    id,
    is_bot: false as const,
    first_name: `Admin ${id}`,
    language_code: languageCode
});

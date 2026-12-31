import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { importSettings } from '../src/@generic/constant/import-settings.constant.ts';
import { IngestionLayer } from '../src/ingestion/layer/ingestion.layer.ts';
import { IngestionService } from '../src/ingestion/service/ingestion.service.ts';

const program = Effect.gen(function* () {
    const ingestionService = yield* IngestionService;

    const settings = yield* importSettings;

    return yield* ingestionService.ingest(settings);
});

const dependencies = Layer.merge(NodeServices.layer, CoreLayer.pipe(Layer.provideMerge(DbService.layer)));
const services = IngestionLayer.pipe(Layer.provide(dependencies));

NodeRuntime.runMain(program.pipe(Effect.provide(services)));

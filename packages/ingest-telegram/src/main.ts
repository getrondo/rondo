import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { importSettings } from './import-settings';
import { ingest } from './ingest.effect';

const program = Effect.gen(function* () {
    const settings = yield* importSettings;

    return yield* ingest(settings);
});

NodeRuntime.runMain(program.pipe(Effect.provide([NodeServices.layer, CoreLayer.pipe(Layer.provideMerge(DbService.layer))])));

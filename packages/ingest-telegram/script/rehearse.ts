import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { isEmptyArray } from '@rnw-community/shared';
import { assertLocal, CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import { runMigrations } from '@rondo/db/migration';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { importSettings } from '../src/@generic/constant/import-settings.constant.ts';
import { IngestionLayer } from '../src/ingestion/layer/ingestion.layer.ts';
import { IngestionService } from '../src/ingestion/service/ingestion.service.ts';
import { RehearsalService } from '../src/rehearsal/service/rehearsal.service.ts';

const rehearsal = Effect.gen(function* () {
    const ingestionService = yield* IngestionService;
    const rehearsalService = yield* RehearsalService;

    const settings = yield* importSettings;
    const before = yield* rehearsalService.takeCountsBeforeMigration();
    yield* runMigrations();
    yield* ingestionService.ingest(settings);
    const first = yield* rehearsalService.takeCounts();
    yield* ingestionService.ingest(settings);
    const second = yield* rehearsalService.takeCounts();

    for (const [name, value] of first) {
        yield* Effect.logInfo(
            `${name}: ${before.get(name) ?? 'n/a'} -> ${value}${second.get(name) === value ? '' : ` -> ${second.get(name)} CHANGED`}`
        );
    }

    const changed = [...first].filter(([name, value]) => second.get(name) !== value);
    yield* Effect.logInfo(isEmptyArray(changed) ? 'Second import changed nothing' : `Second import changed ${changed.length} counts`);
});

const guard = Layer.effectDiscard(Config.String('DATABASE_URL').pipe(Effect.flatMap(databaseUrl => assertLocal(databaseUrl))));

const dependencies = Layer.merge(NodeServices.layer, CoreLayer.pipe(Layer.provideMerge(DbService.layer.pipe(Layer.provide(guard)))));
const services = Layer.merge(IngestionLayer, RehearsalService.layer).pipe(Layer.provideMerge(dependencies));

NodeRuntime.runMain(rehearsal.pipe(Effect.provide(services)));

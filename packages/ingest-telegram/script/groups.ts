import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { GroupsFileSchema } from '@rondo/contracts';
import { GroupSettingsService, CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { OperatorFileService } from '../src/@generic/service/operator-file.service.ts';

const program = Effect.gen(function* () {
    const operatorFileService = yield* OperatorFileService;
    const groupSettingsService = yield* GroupSettingsService;

    const path = yield* Config.String('RONDO_GROUPS_FILE');
    const file = yield* operatorFileService.readPrivateFile(path);
    const groups = yield* Schema.decodeEffect(Schema.fromJsonString(GroupsFileSchema))(file);
    const loaded = yield* groupSettingsService.load(groups);

    yield* Effect.logInfo('Groups loaded', loaded);
});

const dependencies = Layer.merge(NodeServices.layer, CoreLayer.pipe(Layer.provideMerge(DbService.layer)));
const services = OperatorFileService.layer.pipe(Layer.provideMerge(dependencies));

NodeRuntime.runMain(program.pipe(Effect.provide(services)));

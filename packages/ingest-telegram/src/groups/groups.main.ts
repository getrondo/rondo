import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { GroupsFileSchema } from '@rondo/contracts';
import { CoreLayer, GroupSettingsService } from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { readPrivateFile } from '../approvals/read-private-file';

const program = Effect.gen(function* () {
    const groupSettingsService = yield* GroupSettingsService;

    const path = yield* Config.String('RONDO_GROUPS_FILE');
    const file = yield* readPrivateFile(path);
    const groups = yield* Schema.decodeEffect(Schema.fromJsonString(GroupsFileSchema))(file);
    const loaded = yield* groupSettingsService.load(groups);

    yield* Effect.logInfo('Groups loaded', loaded);
});

NodeRuntime.runMain(program.pipe(Effect.provide([NodeServices.layer, CoreLayer.pipe(Layer.provideMerge(DbService.layer))])));
